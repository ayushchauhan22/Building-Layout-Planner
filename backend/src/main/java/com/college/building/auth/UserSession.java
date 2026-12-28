package com.college.building.auth;

import com.college.building.user.User;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.FetchType;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Index;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.ManyToOne;
import jakarta.persistence.Table;

import java.time.Instant;

// Server-side login session. Only the SHA-256 hash of the cookie value is stored, never the cookie itself.
@Entity
@Table(name = "user_sessions", indexes = {
        @Index(name = "idx_user_sessions_token", columnList = "tokenHash", unique = true),
        @Index(name = "idx_user_sessions_prev", columnList = "previousTokenHash")
})
public class UserSession {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @ManyToOne(fetch = FetchType.EAGER, optional = false)
    @JoinColumn(name = "user_id", nullable = false)
    private User user;

    @Column(nullable = false, length = 64)
    private String tokenHash;

    // The token before the last rotation stays valid for a few seconds so parallel requests do not fail
    @Column(length = 64)
    private String previousTokenHash;
    private Instant previousValidUntil;

    private Instant createdAt;
    private Instant lastSeenAt;
    private Instant rotatedAt;
    private Instant expiresAt;

    public Long getId() { return id; }

    public User getUser() { return user; }
    public void setUser(User user) { this.user = user; }

    public String getTokenHash() { return tokenHash; }
    public void setTokenHash(String tokenHash) { this.tokenHash = tokenHash; }

    public String getPreviousTokenHash() { return previousTokenHash; }
    public void setPreviousTokenHash(String previousTokenHash) { this.previousTokenHash = previousTokenHash; }

    public Instant getPreviousValidUntil() { return previousValidUntil; }
    public void setPreviousValidUntil(Instant previousValidUntil) { this.previousValidUntil = previousValidUntil; }

    public Instant getCreatedAt() { return createdAt; }
    public void setCreatedAt(Instant createdAt) { this.createdAt = createdAt; }

    public Instant getLastSeenAt() { return lastSeenAt; }
    public void setLastSeenAt(Instant lastSeenAt) { this.lastSeenAt = lastSeenAt; }

    public Instant getRotatedAt() { return rotatedAt; }
    public void setRotatedAt(Instant rotatedAt) { this.rotatedAt = rotatedAt; }

    public Instant getExpiresAt() { return expiresAt; }
    public void setExpiresAt(Instant expiresAt) { this.expiresAt = expiresAt; }
}
