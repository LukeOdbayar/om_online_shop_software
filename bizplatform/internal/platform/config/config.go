// Package config reads settings from environment variables.
package config

import (
	"errors"
	"net/url"
	"os"
	"time"
)

type Config struct {
	Port          string
	DatabaseURL   string
	JWTSecret     []byte
	AccessTTL     time.Duration
	RefreshTTL    time.Duration
	CORSOrigin    string
	AdminEmail    string // used once, to create the first owner account
	AdminPassword string
	LogKey        string // shared with the website so it can send its errors here
}

func Load() (Config, error) {
	c := Config{
		Port:          env("PORT", "8080"),
		DatabaseURL:   os.Getenv("DATABASE_URL"),
		JWTSecret:     []byte(os.Getenv("JWT_SECRET")),
		AccessTTL:     15 * time.Minute,
		RefreshTTL:    30 * 24 * time.Hour,
		CORSOrigin:    env("CORS_ORIGIN", "http://localhost:5173"),
		AdminEmail:    os.Getenv("ADMIN_EMAIL"),
		AdminPassword: os.Getenv("ADMIN_PASSWORD"),
		LogKey:        os.Getenv("LOG_KEY"),
	}
	if c.DatabaseURL == "" {
		return c, errors.New("DATABASE_URL is missing. Set it in .env (or let docker-compose.yml set it)")
	}
	if len(c.JWTSecret) < 32 {
		return c, errors.New("JWT_SECRET is too short (needs 32+ characters). Make one with: openssl rand -base64 48")
	}
	return c, nil
}

// SafeDatabaseURL is the database address with the password hidden, for logs.
func (c Config) SafeDatabaseURL() string {
	u, err := url.Parse(c.DatabaseURL)
	if err != nil {
		return "(cannot read DATABASE_URL)"
	}
	return u.Redacted()
}

// Warnings lists settings that work but are not safe for a real shop.
func (c Config) Warnings() []string {
	var w []string
	if c.AdminPassword == "change-this-password" {
		w = append(w, "ADMIN_PASSWORD is still the example value. Change it in .env")
	}
	if string(c.JWTSecret) == "replace-with-a-long-random-string-at-least-32-chars" {
		w = append(w, "JWT_SECRET is still the example value. Anyone could make login tokens. Change it in .env")
	}
	if c.LogKey == "" {
		w = append(w, "LOG_KEY is empty, so website errors are not saved to the error log. Set the same LOG_KEY in bizplatform/.env and web/.env.local")
	} else if len(c.LogKey) < 24 {
		w = append(w, "LOG_KEY is short. Use 24+ random characters")
	}
	return w
}

func env(key, fallback string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return fallback
}
