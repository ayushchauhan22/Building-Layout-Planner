package com.college.building.storage;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import org.springframework.data.domain.Persistable;

import java.time.Instant;

/** An uploaded floor-plan image. The content type follows from the ending of the key. */
@Entity
@Table(name = "stored_images")
public class StoredImage implements Persistable<String> {

    @Id
    @Column(length = 80)
    private String imageKey;

    // The H2 database of the tests holds at most 1 MB in such a column, PostgreSQL far more than our 8 MB limit
    @Column(nullable = false, columnDefinition = "bytea")
    private byte[] data;

    @Column(nullable = false)
    private Instant createdAt;

    protected StoredImage() {
    }

    public StoredImage(String imageKey, byte[] data) {
        this.imageKey = imageKey;
        this.data = data;
        this.createdAt = Instant.now();
    }

    @Override
    public String getId() {
        return imageKey;
    }

    /** Images are only ever added, never changed, so there is no need to look for an existing row first. */
    @Override
    public boolean isNew() {
        return true;
    }

    public byte[] getData() {
        return data;
    }
}
