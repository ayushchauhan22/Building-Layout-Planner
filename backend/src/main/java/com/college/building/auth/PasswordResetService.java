package com.college.building.auth;

import com.college.building.user.User;
import com.college.building.user.UserRepository;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.security.SecureRandom;
import java.time.Duration;
import java.time.Instant;
import java.util.Base64;

@Service
public class PasswordResetService {

    private static final SecureRandom RANDOM = new SecureRandom();
    private static final Duration LIFETIME = Duration.ofMinutes(30);
    private static final Duration MIN_INTERVAL = Duration.ofSeconds(60);

    private final PasswordResetTokenRepository tokens;
    private final UserRepository users;
    private final PasswordEncoder encoder;
    private final SessionService sessions;
    private final ResetMailer mailer;
    private final String frontendOrigin;

    public PasswordResetService(PasswordResetTokenRepository tokens, UserRepository users, PasswordEncoder encoder,
                                SessionService sessions, ResetMailer mailer,
                                @Value("${app.cors.allowed-origin}") String frontendOrigin) {
        this.tokens = tokens;
        this.users = users;
        this.encoder = encoder;
        this.sessions = sessions;
        this.mailer = mailer;
        this.frontendOrigin = frontendOrigin.endsWith("/") ? frontendOrigin.substring(0, frontendOrigin.length() - 1) : frontendOrigin;
    }

    /** Always returns normally, whether or not the address belongs to an account (no account enumeration). */
    @Transactional
    public void request(String email) {
        User user = users.findByEmailIgnoreCase(email.trim().toLowerCase()).orElse(null);
        if (user == null) {
            return;
        }
        Instant now = Instant.now();
        boolean tooSoon = tokens.findTopByUserIdOrderByCreatedAtDesc(user.getId())
                .map(last -> last.getCreatedAt().plus(MIN_INTERVAL).isAfter(now))
                .orElse(false);
        if (tooSoon) {
            return;
        }

        byte[] bytes = new byte[32];
        RANDOM.nextBytes(bytes);
        String token = Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);

        PasswordResetToken entity = new PasswordResetToken();
        entity.setUser(user);
        entity.setTokenHash(SessionService.hash(token));
        entity.setCreatedAt(now);
        entity.setExpiresAt(now.plus(LIFETIME));
        tokens.save(entity);

        mailer.sendResetLink(user.getEmail(), user.getName(), frontendOrigin + "/reset-password?token=" + token);
    }

    /** Sets the new password, burns the token and ends every session of that user. */
    @Transactional
    public void reset(String token, String newPassword) {
        PasswordResetToken entity = tokens.findByTokenHash(SessionService.hash(token))
                .filter(t -> t.getUsedAt() == null && t.getExpiresAt().isAfter(Instant.now()))
                .orElseThrow(() -> new IllegalArgumentException("This reset link is invalid or has expired. Ask for a new one."));

        User user = entity.getUser();
        user.setPassword(encoder.encode(newPassword));
        users.save(user);
        entity.setUsedAt(Instant.now());
        tokens.save(entity);
        sessions.invalidateAllFor(user);
    }

    @Scheduled(fixedDelayString = "PT6H")
    @Transactional
    public void purgeExpired() {
        tokens.deleteExpired(Instant.now().minus(Duration.ofDays(1)));
    }
}
