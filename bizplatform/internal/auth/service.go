package auth

import (
	"context"
	"database/sql"
	"errors"
	"log/slog"
	"net/http"
	"strings"
	"sync"
	"time"

	"bizplatform/internal/platform/httpx"
	"bizplatform/internal/platform/security"
)

type TokenPair struct {
	AccessToken  string `json:"access_token"`
	RefreshToken string `json:"refresh_token"`
	ExpiresIn    int    `json:"expires_in"` // seconds
	TokenType    string `json:"token_type"`
}

type Service struct {
	repo       *Repo
	tokens     *security.Tokens
	accessTTL  time.Duration
	refreshTTL time.Duration
}

func NewService(repo *Repo, tokens *security.Tokens, accessTTL, refreshTTL time.Duration) *Service {
	return &Service{repo: repo, tokens: tokens, accessTTL: accessTTL, refreshTTL: refreshTTL}
}

var errBadLogin = httpx.NewError(http.StatusUnauthorized, "bad_login", "Wrong email or password")

// Used when the email doesn't exist, so a wrong email takes as long as a
// wrong password (attackers can't tell which emails are registered).
var dummyHash = sync.OnceValue(func() string {
	h, _ := security.HashPassword("not-a-real-password")
	return h
})

func (s *Service) Login(ctx context.Context, email, password string) (TokenPair, error) {
	u, err := s.repo.userByEmail(ctx, strings.TrimSpace(email))
	if errors.Is(err, sql.ErrNoRows) {
		security.CheckPassword(dummyHash(), password)
		return TokenPair{}, errBadLogin
	}
	if err != nil {
		return TokenPair{}, err
	}
	if !security.CheckPassword(u.passwordHash, password) || !u.IsActive {
		return TokenPair{}, errBadLogin
	}
	return s.issue(ctx, u)
}

func (s *Service) Refresh(ctx context.Context, refreshToken string) (TokenPair, error) {
	userID, err := s.repo.useRefresh(ctx, security.HashToken(refreshToken))
	if errors.Is(err, sql.ErrNoRows) {
		return TokenPair{}, httpx.ErrUnauthorized
	}
	if err != nil {
		return TokenPair{}, err
	}
	u, err := s.repo.userByID(ctx, userID)
	if errors.Is(err, sql.ErrNoRows) || (err == nil && !u.IsActive) {
		return TokenPair{}, httpx.ErrUnauthorized
	}
	if err != nil {
		return TokenPair{}, err
	}
	return s.issue(ctx, u)
}

func (s *Service) Logout(ctx context.Context, refreshToken string) error {
	return s.repo.revokeRefresh(ctx, security.HashToken(refreshToken))
}

func (s *Service) issue(ctx context.Context, u User) (TokenPair, error) {
	perms, err := s.repo.permissions(ctx, u.ID)
	if err != nil {
		return TokenPair{}, err
	}
	now := time.Now()
	access, err := s.tokens.Sign(security.Claims{
		UserID:    u.ID,
		Name:      u.FullName,
		Perms:     perms,
		IssuedAt:  now.Unix(),
		ExpiresAt: now.Add(s.accessTTL).Unix(),
	})
	if err != nil {
		return TokenPair{}, err
	}
	refresh, hash, err := security.NewRefreshToken()
	if err != nil {
		return TokenPair{}, err
	}
	if err := s.repo.saveRefresh(ctx, u.ID, hash, now.Add(s.refreshTTL)); err != nil {
		return TokenPair{}, err
	}
	return TokenPair{
		AccessToken:  access,
		RefreshToken: refresh,
		ExpiresIn:    int(s.accessTTL.Seconds()),
		TokenType:    "Bearer",
	}, nil
}

func (s *Service) CreateUser(ctx context.Context, actorID string, in NewUser) (User, error) {
	in.Email = strings.TrimSpace(in.Email)
	in.FullName = strings.TrimSpace(in.FullName)
	switch {
	case !strings.Contains(in.Email, "@"):
		return User{}, httpx.BadRequest("Enter a valid email")
	case in.FullName == "":
		return User{}, httpx.BadRequest("Enter the user's name")
	case len(in.Password) < 10:
		return User{}, httpx.BadRequest("Password must be at least 10 characters")
	case len(in.Roles) == 0:
		return User{}, httpx.BadRequest("Give the user at least one role")
	}
	hash, err := security.HashPassword(in.Password)
	if err != nil {
		return User{}, err
	}
	id, err := s.repo.createUser(ctx, actorID, in, hash)
	if err != nil {
		return User{}, err
	}
	return s.repo.userByID(ctx, id)
}

func (s *Service) ListUsers(ctx context.Context) ([]User, error) { return s.repo.listUsers(ctx) }

// BootstrapOwner creates the first owner account when the database has no users.
func (s *Service) BootstrapOwner(ctx context.Context, email, password string) error {
	if email == "" || password == "" {
		return nil
	}
	n, err := s.repo.countUsers(ctx)
	if err != nil || n > 0 {
		return err
	}
	if _, err := s.CreateUser(ctx, "", NewUser{
		Email: email, FullName: "Owner", Password: password, Roles: []string{"owner"},
	}); err != nil {
		return err
	}
	slog.Info("created the first owner account", "email", email)
	return nil
}
