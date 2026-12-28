package com.college.building.storage;

import jakarta.annotation.PostConstruct;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.util.Optional;
import java.util.UUID;
import java.util.regex.Pattern;

/**
 * File storage for uploaded floor-plan images. Today this is a directory on disk; the rest of the application
 * only knows the opaque key, so it can be swapped for S3 / object storage without touching the database.
 */
@Service
public class StorageService {

    public record StoredFile(String key, String contentType, long size) {
    }

    private static final Pattern KEY_PATTERN =
            Pattern.compile("^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\\.(png|jpg|webp)$");

    private final Path root;
    private final long maxBytes;

    public StorageService(@Value("${app.storage.dir:./uploads}") String dir,
                          @Value("${app.storage.max-image-bytes:8388608}") long maxBytes) {
        this.root = Paths.get(dir).toAbsolutePath().normalize();
        this.maxBytes = maxBytes;
    }

    @PostConstruct
    void init() throws IOException {
        Files.createDirectories(root);
    }

    public static boolean isValidKey(String key) {
        return key != null && KEY_PATTERN.matcher(key).matches();
    }

    /** Validates the bytes really are PNG / JPEG / WebP (the file name and browser content type are not trusted). */
    public StoredFile store(byte[] bytes) {
        if (bytes == null || bytes.length == 0) {
            throw new IllegalArgumentException("The file is empty");
        }
        if (bytes.length > maxBytes) {
            throw new IllegalArgumentException("The image is larger than " + (maxBytes / (1024 * 1024)) + " MB");
        }
        String extension;
        String contentType;
        if (startsWith(bytes, 0x89, 'P', 'N', 'G')) {
            extension = "png";
            contentType = "image/png";
        } else if (startsWith(bytes, 0xFF, 0xD8, 0xFF)) {
            extension = "jpg";
            contentType = "image/jpeg";
        } else if (bytes.length > 12 && new String(bytes, 0, 4, StandardCharsets.US_ASCII).equals("RIFF")
                && new String(bytes, 8, 4, StandardCharsets.US_ASCII).equals("WEBP")) {
            extension = "webp";
            contentType = "image/webp";
        } else {
            throw new IllegalArgumentException("Only PNG, JPEG or WebP images are supported");
        }

        String key = UUID.randomUUID() + "." + extension;
        try {
            Files.write(root.resolve(key), bytes);
        } catch (IOException ex) {
            throw new UncheckedIOException("Could not store the file", ex);
        }
        return new StoredFile(key, contentType, bytes.length);
    }

    public boolean exists(String key) {
        return isValidKey(key) && Files.isRegularFile(root.resolve(key).normalize());
    }

    public Optional<byte[]> load(String key) {
        if (!isValidKey(key)) {
            return Optional.empty();
        }
        Path file = root.resolve(key).normalize();
        if (!file.startsWith(root) || !Files.isRegularFile(file)) {
            return Optional.empty();
        }
        try {
            return Optional.of(Files.readAllBytes(file));
        } catch (IOException ex) {
            throw new UncheckedIOException(ex);
        }
    }

    public static String contentTypeOf(String key) {
        if (key.endsWith(".png")) return "image/png";
        if (key.endsWith(".jpg")) return "image/jpeg";
        return "image/webp";
    }

    private static boolean startsWith(byte[] bytes, int... prefix) {
        if (bytes.length < prefix.length) {
            return false;
        }
        for (int i = 0; i < prefix.length; i++) {
            if ((bytes[i] & 0xFF) != prefix[i]) {
                return false;
            }
        }
        return true;
    }
}
