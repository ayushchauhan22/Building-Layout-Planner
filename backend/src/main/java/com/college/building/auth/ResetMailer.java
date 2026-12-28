package com.college.building.auth;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.mail.SimpleMailMessage;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.stereotype.Service;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.time.Instant;

/**
 * Delivers the password-reset link.
 * - with spring.mail.host configured: a real e-mail
 * - otherwise (local development): a text file in "<storage dir>/dev-outbox". The link is a secret, so it is never
 *   written to the application log.
 */
@Service
public class ResetMailer {

    private static final Logger log = LoggerFactory.getLogger(ResetMailer.class);

    private final ObjectProvider<JavaMailSender> mailSender;
    private final Path outbox;
    private final String from;

    public ResetMailer(ObjectProvider<JavaMailSender> mailSender,
                       @Value("${app.storage.dir:./uploads}") String storageDir,
                       @Value("${app.mail.from:no-reply@building-planner.local}") String from) {
        this.mailSender = mailSender;
        this.outbox = Paths.get(storageDir).toAbsolutePath().normalize().resolve("dev-outbox");
        this.from = from;
    }

    public void sendResetLink(String toEmail, String name, String link) {
        String body = "Hello " + name + ",\n\nUse this link to choose a new Building Planner password. "
                + "It works once and expires in 30 minutes:\n\n" + link
                + "\n\nIf you did not ask for this, ignore this message.\n";
        JavaMailSender sender = mailSender.getIfAvailable();
        try {
            if (sender != null) {
                SimpleMailMessage message = new SimpleMailMessage();
                message.setFrom(from);
                message.setTo(toEmail);
                message.setSubject("Reset your Building Planner password");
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
}
