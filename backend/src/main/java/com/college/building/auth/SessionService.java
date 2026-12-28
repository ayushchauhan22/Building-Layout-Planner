package com.college.building.auth;

import com.college.building.user.User;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.time.Duration;
import java.time.Instant;
import java.util.Base64;
import java.util.HexFormat;
import java.util.Optional;

/**
 * Server-managed sessions.
 * - the browser only ever holds an opaque random token in an HttpOnly cookie
 * - the database stores its SHA-256 hash, so a database leak does not leak usable sessions
 * - idle timeout, absolute timeout and token rotation are configured in application.properties
 */
@Service
public class SessionService {

    /** Result of resolving a cookie: the session plus, when the token was rotated, the new cookie value. */
    public record Resolved(UserSession session, String rotatedToken) {
    }

    private static final SecureRandom RANDOM = new SecureRandom();
    private static final Duration ROTATION_GRACE = Duration.ofSeconds(60);
    private static final Duration TOUCH_INTERVAL = Duration.ofMinutes(1);

    private final UserSessionRepository repository;
    private final Duration idleTimeout;
    private final Duration absoluteTimeout;
    private final Duration rotateAfter;
    private final byte[] csrfSecret;

    public SessionService(
            UserSessionRepository repository,
            @Value("${app.session.idle-minutes:480}") long idleMinutes,
            @Value("${app.session.absolute-days:7}") long absoluteDays,
            @Value("${app.session.rotate-minutes:15}") long rotateMinutes,
            @Value("${app.security.csrf-secret:}") String csrfSecret
    ) {
        this.repository = repository;
        this.idleTimeout = Duration.ofMinutes(idleMinutes);
        this.absoluteTimeout = Duration.ofDays(absoluteDays);
        this.rotateAfter = Duration.ofMinutes(rotateMinutes);
        if (csrfSecret == null || csrfSecret.isBlank()) {
            // No configured secret: use a random one. CSRF tokens are re-fetched from /api/auth/me after a restart.
            this.csrfSecret = new byte[32];
            RANDOM.nextBytes(this.csrfSecret);
        } else {
            this.csrfSecret = csrfSecret.getBytes(StandardCharsets.UTF_8);
        }
    }

    public Duration cookieMaxAge() {
        return absoluteTimeout;
    }

    /** Creates a brand-new session (always a new token, so a session id can never be fixated). Returns the raw token. */
    @Transactional
    public String create(User user) {
        String token = newToken();
        Instant now = Instant.now();
        UserSession session = new UserSession();
        session.setUser(user);
        session.setTokenHash(hash(token));
        session.setCreatedAt(now);
        session.setLastSeenAt(now);
        session.setRotatedAt(now);
        session.setExpiresAt(now.plus(absoluteTimeout));
        repository.save(session);
        return token;
    }

    /** Looks the cookie value up; applies idle/absolute expiry and rotation. Empty = not logged in. */
    @Transactional
    public Optional<Resolved> resolve(String token) {
        if (token == null || token.isBlank() || token.length() > 128) {
            return Optional.empty();
        }
        Instant now = Instant.now();
        String tokenHash = hash(token);

        Optional<UserSession> found = repository.findByTokenHash(tokenHash);
        boolean viaPrevious = false;
        if (found.isEmpty()) {
            found = repository.findByPreviousTokenHashAndPreviousValidUntilAfter(tokenHash, now);
            viaPrevious = found.isPresent();
        }
        if (found.isEmpty()) {
            return Optional.empty();
        }

        UserSession session = found.get();
        boolean idleExpired = session.getLastSeenAt().plus(idleTimeout).isBefore(now);
        boolean absoluteExpired = session.getExpiresAt().isBefore(now);
        if (idleExpired || absoluteExpired) {
            repository.delete(session);
            return Optional.empty();
        }

        String rotatedToken = null;
        if (!viaPrevious && session.getRotatedAt().plus(rotateAfter).isBefore(now)) {
            rotatedToken = newToken();
            session.setPreviousTokenHash(session.getTokenHash());
            session.setPreviousValidUntil(now.plus(ROTATION_GRACE));
            session.setTokenHash(hash(rotatedToken));
            session.setRotatedAt(now);
            session.setLastSeenAt(now);
            repository.save(session);
        } else if (session.getLastSeenAt().plus(TOUCH_INTERVAL).isBefore(now)) {
            session.setLastSeenAt(now);
            repository.save(session);
        }
        return Optional.of(new Resolved(session, rotatedToken));
    }

    @Transactional
    public void invalidate(String token) {
        if (token == null || token.isBlank()) {
            return;
        }
        String tokenHash = hash(token);
        repository.findByTokenHash(tokenHash).ifPresent(repository::delete);
    }

    @Transactional
    public void invalidateAllFor(User user) {
        repository.deleteAllForUser(user.getId());
    }

    /** Anti-CSRF token bound to the session id; the client keeps it in memory and sends it in X-CSRF-Token. */
    public String csrfTokenFor(UserSession session) {
        try {
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(csrfSecret, "HmacSHA256"));
            byte[] digest = mac.doFinal(("csrf:" + session.getId()).getBytes(StandardCharsets.UTF_8));
            return Base64.getUrlEncoder().withoutPadding().encodeToString(digest);
        } catch (Exception ex) {
            throw new IllegalStateException("Could not create CSRF token", ex);
        }
    }

    public boolean csrfTokenMatches(UserSession session, String candidate) {
        if (candidate == null) {
            return false;
        }
        return MessageDigest.isEqual(
                csrfTokenFor(session).getBytes(StandardCharsets.UTF_8),
                candidate.getBytes(StandardCharsets.UTF_8));
    }

    @Scheduled(fixedDelayString = "PT1H")
    @Transactional
    public void purgeExpired() {
        repository.deleteExpired(Instant.now());
    }

    private static String newToken() {
        byte[] bytes = new byte[32];
        RANDOM.nextBytes(bytes);
        return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
    }

    static String hash(String token) {
        try {
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            return HexFormat.of().formatHex(digest.digest(token.getBytes(StandardCharsets.UTF_8)));
        } catch (NoSuchAlgorithmException ex) {
            throw new IllegalStateException(ex);
        }
    }
}
