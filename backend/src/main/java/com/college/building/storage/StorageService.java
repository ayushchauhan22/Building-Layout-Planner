package com.college.building.storage;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.time.Duration;
import java.time.Instant;
import java.util.Optional;
import java.util.UUID;
import java.util.regex.Pattern;

/**
 * Storage for uploaded floor-plan images. They are kept in the database, because free servers lose their files on
 * every restart. Images uploaded by older versions are still read from the storage directory. The rest of the
 * application only knows the opaque key.
 */
@Service
public class StorageService {

    public record StoredFile(String key, String contentType, long size) {
    }

    private static final Pattern KEY_PATTERN =
            Pattern.compile("^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\\.(png|jpg|webp)$");

    private final StoredImageRepository images;
    private final Path root;
    private final long maxBytes;
    private final long maxTotalBytes;

    public StorageService(StoredImageRepository images,
                          @Value("${app.storage.dir:./uploads}") String dir,
                          @Value("${app.storage.max-image-bytes:8388608}") long maxBytes,
                          @Value("${app.storage.max-total-bytes:314572800}") long maxTotalBytes) {
        this.images = images;
        this.root = Paths.get(dir).toAbsolutePath().normalize();
        this.maxBytes = maxBytes;
        this.maxTotalBytes = maxTotalBytes;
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

        // A free database is small; once it is full, nothing at all could be saved any more
        if (images.totalBytes() + bytes.length > maxTotalBytes) {
            throw new IllegalArgumentException("There is no space left for more images. Please continue without one");
        }

        String key = UUID.randomUUID() + "." + extension;
        images.save(new StoredImage(key, bytes));
        return new StoredFile(key, contentType, bytes.length);
    }

    public boolean exists(String key) {
        return isValidKey(key) && (images.existsById(key) || Files.isRegularFile(root.resolve(key)));
    }

    public Optional<byte[]> load(String key) {
        if (!isValidKey(key)) {
            return Optional.empty();
        }
        Optional<byte[]> stored = images.findById(key).map(StoredImage::getData);
        if (stored.isPresent()) {
            return stored;
        }
        // a valid key contains no slashes, so this cannot leave the directory
        Path file = root.resolve(key);
        if (!Files.isRegularFile(file)) {
            return Optional.empty();
        }
        try {
            return Optional.of(Files.readAllBytes(file));
        } catch (IOException ex) {
            throw new UncheckedIOException(ex);
        }
    }

    /** An image is uploaded before its template is saved, so give people a day to finish. */
    @Scheduled(fixedDelayString = "PT6H")
    @Transactional
    public void purgeUnused() {
        images.deleteUnused(Instant.now().minus(Duration.ofDays(1)));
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
