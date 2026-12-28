package com.college.building.storage;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;

import java.time.Instant;

public interface StoredImageRepository extends JpaRepository<StoredImage, String> {

    /** Images that were uploaded but never saved with a template, or whose template is gone. */
    @Modifying
    @Query("delete from StoredImage i where i.createdAt < :before "
            + "and not exists (select t.id from Template t where t.imageKey = i.imageKey)")
    int deleteUnused(Instant before);

    @Query(value = "select coalesce(sum(octet_length(data)), 0) from stored_images", nativeQuery = true)
    long totalBytes();
}
