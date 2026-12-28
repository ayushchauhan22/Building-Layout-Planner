package com.college.building.auth;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.mail.javamail.JavaMailSender;

import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.nio.file.Path;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;

class ResetMailerTest {

    private record Request(String key, String body) {
    }

    @Test
    void withABrevoKeyTheLinkIsEmailedThroughTheWebApi(@TempDir Path storage) throws Exception {
        CompletableFuture<Request> received = new CompletableFuture<>();
        HttpServer server = HttpServer.create(new InetSocketAddress(InetAddress.getLoopbackAddress(), 0), 0);
        server.createContext("/", exchange -> {
            String body = new String(exchange.getRequestBody().readAllBytes());
            exchange.sendResponseHeaders(201, -1);
            exchange.close();
            received.complete(new Request(exchange.getRequestHeaders().getFirst("api-key"), body));
        });
        server.start();
        try {
            @SuppressWarnings("unchecked")
            ObjectProvider<JavaMailSender> noMailServer = mock(ObjectProvider.class);
            ResetMailer mailer = new ResetMailer(noMailServer, storage.toString(), "planner@example.com", "secret-key",
                    "http://localhost:" + server.getAddress().getPort() + "/");

            mailer.sendResetLink("user@example.com", "Asha", "https://planner.example/reset-password?token=abc");

            Request request = received.get(10, TimeUnit.SECONDS);
            JsonNode message = new ObjectMapper().readTree(request.body());
            assertThat(request.key()).isEqualTo("secret-key");
            assertThat(message.at("/sender/email").asText()).isEqualTo("planner@example.com");
            assertThat(message.at("/to/0/email").asText()).isEqualTo("user@example.com");
            assertThat(message.at("/subject").asText()).contains("Reset");
            assertThat(message.at("/textContent").asText()).contains("https://planner.example/reset-password?token=abc");
            assertThat(storage.resolve("dev-outbox")).doesNotExist();
        } finally {
            server.stop(0);
        }
    }
}
