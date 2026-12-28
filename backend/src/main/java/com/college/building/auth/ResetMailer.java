package com.college.building.auth;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.MediaType;
import org.springframework.http.client.SimpleClientHttpRequestFactory;
import org.springframework.mail.SimpleMailMessage;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.stereotype.Service;
import org.springframework.web.client.RestClient;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Map;

/**
 * Delivers the password-reset link.
 * - with app.mail.brevo-key configured: a real e-mail through Brevo's web API (free hosting plans block mail ports)
 * - with spring.mail.host configured: a real e-mail through that mail server
 * - otherwise (local development): a text file in "<storage dir>/dev-outbox". The link is a secret, so it is never
 *   written to the application log.
 */
@Service
public class ResetMailer {

    private static final String SUBJECT = "Reset your Building Planner password";
    private static final Logger log = LoggerFactory.getLogger(ResetMailer.class);

    private final ObjectProvider<JavaMailSender> mailSender;
    private final Path outbox;
    private final String from;
    private final String brevoKey;
    private final RestClient brevo;

    public ResetMailer(ObjectProvider<JavaMailSender> mailSender,
                       @Value("${app.storage.dir:./uploads}") String storageDir,
                       @Value("${app.mail.from:no-reply@building-planner.local}") String from,
                       @Value("${app.mail.brevo-key:}") String brevoKey,
                       @Value("${app.mail.brevo-url:https://api.brevo.com/v3/smtp/email}") String brevoUrl) {
        this.mailSender = mailSender;
        this.outbox = Paths.get(storageDir).toAbsolutePath().normalize().resolve("dev-outbox");
        this.from = from;
        this.brevoKey = brevoKey;
        SimpleClientHttpRequestFactory http = new SimpleClientHttpRequestFactory();
        http.setConnectTimeout(Duration.ofSeconds(10));
        http.setReadTimeout(Duration.ofSeconds(10));
        this.brevo = RestClient.builder().requestFactory(http).baseUrl(brevoUrl).build();
    }

    public void sendResetLink(String toEmail, String name, String link) {
        String body = "Hello " + name + ",\n\nUse this link to choose a new Building Planner password. "
                + "It works once and expires in 30 minutes:\n\n" + link
                + "\n\nIf you did not ask for this, ignore this message.\n";
        if (!brevoKey.isBlank()) {
            // In the background: a slower answer would tell a stranger that the account exists
            Thread.startVirtualThread(() -> sendWithBrevo(toEmail, body));
            return;
        }
        JavaMailSender sender = mailSender.getIfAvailable();
        try {
            if (sender != null) {
                SimpleMailMessage message = new SimpleMailMessage();
                message.setFrom(from);
                message.setTo(toEmail);
                message.setSubject(SUBJECT);
                message.setText(body);
                sender.send(message);
            } else {
                Files.createDirectories(outbox);
                Files.writeString(outbox.resolve("reset-" + Instant.now().toEpochMilli() + ".txt"),
                        "To: " + toEmail + "\n\n" + body, StandardCharsets.UTF_8);
            }
        } catch (IOException | RuntimeException ex) {
            // Never tell the caller whether the account exists; just record that delivery failed
            log.warn("Could not deliver a password reset message: {}", ex.getClass().getSimpleName());
        }
    }

    private void sendWithBrevo(String toEmail, String body) {
        try {
            brevo.post().header("api-key", brevoKey).contentType(MediaType.APPLICATION_JSON)
                    .body(Map.of("sender", Map.of("name", "Building Planner", "email", from),
                            "to", List.of(Map.of("email", toEmail)), "subject", SUBJECT, "textContent", body))
                    .retrieve().toBodilessEntity();
        } catch (RuntimeException ex) {
            log.warn("Could not deliver a password reset message: {}", ex.getClass().getSimpleName());
        }
    }
}
