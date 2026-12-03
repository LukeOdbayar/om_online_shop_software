package auth

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"slices"
	"strings"
	"sync"
	"time"

	"bizplatform/internal/platform/httpx"
	"bizplatform/internal/platform/security"
	"bizplatform/internal/settings"
)

type TokenPair struct {
	AccessToken  string `json:"access_token"`
	RefreshToken string `json:"refresh_token"`
	ExpiresIn    int    `json:"expires_in"` // seconds
	TokenType    string `json:"token_type"`
}

type Service struct {
	repo       *Repo
	settings   *settings.Repo
	tokens     *security.Tokens
	accessTTL  time.Duration
	refreshTTL time.Duration
}

func NewService(repo *Repo, settingsRepo *settings.Repo, tokens *security.Tokens, accessTTL, refreshTTL time.Duration) *Service {
	return &Service{repo: repo, settings: settingsRepo, tokens: tokens, accessTTL: accessTTL, refreshTTL: refreshTTL}
}

// Errors the apps show to people. The code tells the app which message to show.
var (
	errBadLogin     = httpx.NewError(http.StatusUnauthorized, "bad_login", "Wrong email or password")
	errLocked       = httpx.NewError(http.StatusTooManyRequests, "locked", "Too many wrong passwords. Try again in 15 minutes.")
	errEmailTaken   = httpx.NewError(http.StatusConflict, "email_taken", "A user with this email already exists")
	errLastOwner    = httpx.NewError(http.StatusConflict, "last_owner", "There must always be at least one active owner")
	errSelfChange   = httpx.NewError(http.StatusConflict, "self_change", "You can't disable yourself or change your own role")
	errBadPassword  = httpx.NewError(http.StatusBadRequest, "bad_password", "The current password is wrong")
	errSystemRole   = httpx.NewError(http.StatusConflict, "system_role", "The owner role can't be changed")
	errRoleInUse    = httpx.NewError(http.StatusConflict, "role_in_use", "Move everyone out of this role first")
	errRoleExists   = httpx.NewError(http.StatusConflict, "role_exists", "A role with this name already exists")
	errUserNotFound = httpx.NotFound("User not found")
)

func errWeakPassword(min int) error {
	return httpx.NewError(http.StatusBadRequest, "weak_password",
		fmt.Sprintf("Password must be at least %d characters", min))
}

// Used when the email doesn't exist, so a wrong email takes as long as a
// wrong password (attackers can't tell which emails are registered).
var dummyHash = sync.OnceValue(func() string {
	h, _ := security.HashPassword("not-a-real-password")
	return h
})

// policy reads the login rules; on a database error it falls back to safe defaults.
func (s *Service) policy(ctx context.Context) settings.Settings {
	p, err := s.settings.Get(ctx)
	if err != nil {
		slog.ErrorContext(ctx, "cannot read settings, using defaults", "err", err)
		return settings.Defaults
	}
	return p
}

func (s *Service) Login(ctx context.Context, email, password string) (TokenPair, error) {
	u, err := s.repo.userByEmail(ctx, strings.TrimSpace(email))
	if errors.Is(err, sql.ErrNoRows) {
		security.CheckPassword(dummyHash(), password)
		return TokenPair{}, errBadLogin
	}
	if err != nil {
		return TokenPair{}, err
	}

	until, err := s.repo.lockedUntil(ctx, u.ID)
	if err != nil {
		return TokenPair{}, err
	}
	if until.After(time.Now()) {
		return TokenPair{}, errLocked
	}

	if !security.CheckPassword(u.passwordHash, password) || !u.IsActive {
		if err := s.repo.loginFailed(ctx, u.ID, s.policy(ctx).Lockout); err != nil {
			return TokenPair{}, err
		}
		return TokenPair{}, errBadLogin
	}
	if err := s.repo.loginOK(ctx, u.ID); err != nil {
		return TokenPair{}, err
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

// LogoutEveryoneElse ends every session except the caller's own.
func (s *Service) LogoutEveryoneElse(ctx context.Context, actorID string) (int64, error) {
	return s.repo.revokeOthers(ctx, actorID)
}

func (s *Service) issue(ctx context.Context, u User) (TokenPair, error) {
	perms, err := s.repo.permissions(ctx, u.ID)
	if err != nil {
		return TokenPair{}, err
	}
	refreshTTL := s.refreshTTL
	if days := s.policy(ctx).KeepDays; days > 0 {
		refreshTTL = time.Duration(days) * 24 * time.Hour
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
	if err := s.repo.saveRefresh(ctx, u.ID, hash, now.Add(refreshTTL)); err != nil {
		return TokenPair{}, err
	}
	return TokenPair{
		AccessToken:  access,
		RefreshToken: refresh,
		ExpiresIn:    int(s.accessTTL.Seconds()),
		TokenType:    "Bearer",
	}, nil
}

// ---- Users ----

func checkNameEmail(name, email string) error {
	switch {
	case !strings.Contains(email, "@") || len(email) > 200:
		return httpx.BadRequest("Enter a valid email")
	case name == "" || len(name) > 120:
		return httpx.BadRequest("Enter the user's name")
	}
	return nil
}

// CreateUser adds a user. If no password is given, one is made and returned.
func (s *Service) CreateUser(ctx context.Context, actorID string, in NewUser) (User, string, error) {
	in.Email = strings.TrimSpace(in.Email)
	in.FullName = strings.TrimSpace(in.FullName)
	in.Phone = strings.TrimSpace(in.Phone)
	if err := checkNameEmail(in.FullName, in.Email); err != nil {
		return User{}, "", err
	}
	if len(in.Roles) == 0 {
		return User{}, "", httpx.BadRequest("Give the user a role")
	}
	made := ""
	if in.Password == "" {
		pw, err := security.NewTempPassword()
		if err != nil {
			return User{}, "", err
		}
		in.Password, made = pw, pw
	}
	if min := s.policy(ctx).MinPasswordLength; len(in.Password) < min {
		return User{}, "", errWeakPassword(min)
	}
	hash, err := security.HashPassword(in.Password)
	if err != nil {
		return User{}, "", err
	}
	id, err := s.repo.createUser(ctx, actorID, in, hash)
	if err != nil {
		return User{}, "", err
	}
	u, err := s.repo.userByID(ctx, id)
	return u, made, err
}

func (s *Service) ListUsers(ctx context.Context) ([]User, error) { return s.repo.listUsers(ctx) }

func (s *Service) UpdateUser(ctx context.Context, actorID, id string, ch UserChanges) (User, error) {
	before, err := s.repo.userByID(ctx, id)
	if errors.Is(err, sql.ErrNoRows) {
		return User{}, errUserNotFound
	}
	if err != nil {
		return User{}, err
	}

	name, email := before.FullName, before.Email
	if ch.FullName != nil {
		*ch.FullName = strings.TrimSpace(*ch.FullName)
		name = *ch.FullName
	}
	if ch.Email != nil {
		*ch.Email = strings.TrimSpace(*ch.Email)
		email = *ch.Email
	}
	if ch.Phone != nil {
		*ch.Phone = strings.TrimSpace(*ch.Phone)
	}
	if err := checkNameEmail(name, email); err != nil {
		return User{}, err
	}
	if ch.Roles != nil && len(ch.Roles) == 0 {
		return User{}, httpx.BadRequest("Give the user a role")
	}

	disabling := ch.IsActive != nil && !*ch.IsActive && before.IsActive
	rolesChange := ch.Roles != nil && !slices.Equal(cleanRoles(ch.Roles), cleanRoles(before.Roles))

	// You can't lock yourself out.
	if id == actorID && (disabling || rolesChange) {
		return User{}, errSelfChange
	}
	// Someone must always be able to manage the system.
	losesOwner := slices.Contains(before.Roles, ownerRole) && before.IsActive &&
		(disabling || (rolesChange && !slices.Contains(ch.Roles, ownerRole)))
	if losesOwner {
		n, err := s.repo.countOtherActiveOwners(ctx, id)
		if err != nil {
			return User{}, err
		}
		if n == 0 {
			return User{}, errLastOwner
		}
	}

	if err := s.repo.updateUser(ctx, actorID, before, ch); err != nil {
		return User{}, err
	}
	return s.repo.userByID(ctx, id)
}

// ResetPassword gives the user a new password and logs them out everywhere.
func (s *Service) ResetPassword(ctx context.Context, actorID, id string) (string, error) {
	pw, err := security.NewTempPassword()
	if err != nil {
		return "", err
	}
	hash, err := security.HashPassword(pw)
	if err != nil {
		return "", err
	}
	if err := s.repo.setPassword(ctx, actorID, id, hash, true); err != nil {
		return "", err
	}
	return pw, nil
}

// ChangePassword lets a logged-in person change their own password.
func (s *Service) ChangePassword(ctx context.Context, userID, current, next string) error {
	u, err := s.repo.userByID(ctx, userID)
	if errors.Is(err, sql.ErrNoRows) {
		return httpx.ErrUnauthorized
	}
	if err != nil {
		return err
	}
	if !security.CheckPassword(u.passwordHash, current) {
		return errBadPassword
	}
	if min := s.policy(ctx).MinPasswordLength; len(next) < min {
		return errWeakPassword(min)
	}
	hash, err := security.HashPassword(next)
	if err != nil {
		return err
	}
	return s.repo.setPassword(ctx, userID, userID, hash, false)
}

// BootstrapOwner creates the first owner account when the database has no users.
func (s *Service) BootstrapOwner(ctx context.Context, email, password string) error {
	if email == "" || password == "" {
		return nil
	}
	n, err := s.repo.countUsers(ctx)
	if err != nil || n > 0 {
		return err
	}
	if _, _, err := s.CreateUser(ctx, "", NewUser{
		Email: email, FullName: "Owner", Password: password, Roles: []string{ownerRole},
	}); err != nil {
		return err
	}
	slog.Info("created the first owner account", "email", email)
	return nil
}
