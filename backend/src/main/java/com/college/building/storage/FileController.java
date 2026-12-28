package com.college.building.storage;

import org.springframework.http.CacheControl;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestPart;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

import java.io.IOException;
import java.time.Duration;

@RestController
@RequestMapping("/api/files")
public class FileController {

    public record UploadResponse(String key, String contentType, long size) {
    }

    private final StorageService storage;

    public FileController(StorageService storage) {
        this.storage = storage;
    }

    // Upload step of "New template": returns the key to put into the template request
    @PostMapping("/floor-plans")
    public UploadResponse upload(@RequestPart("file") MultipartFile file) throws IOException {
        StorageService.StoredFile stored = storage.store(file.getBytes());
        return new UploadResponse(stored.key(), stored.contentType(), stored.size());
    }

    // The key is an unguessable random UUID (capability URL), so <img src> works without sending the cookie
    @GetMapping("/{key}")
    public ResponseEntity<byte[]> download(@PathVariable String key) {
        return storage.load(key)
                .map(bytes -> ResponseEntity.ok()
                        .contentType(MediaType.parseMediaType(StorageService.contentTypeOf(key)))
                        .cacheControl(CacheControl.maxAge(Duration.ofDays(365)).cachePublic().immutable())
                        .header("X-Content-Type-Options", "nosniff")
                        .header("Content-Disposition", "inline")
                        .header("Cross-Origin-Resource-Policy", "cross-origin")
                        .body(bytes))
                .orElseGet(() -> ResponseEntity.notFound().build());
    }
}
