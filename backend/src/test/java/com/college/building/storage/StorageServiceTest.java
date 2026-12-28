package com.college.building.storage;

import com.college.building.TestSupport;
import com.college.building.template.Template;
import com.college.building.template.TemplateRepository;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.JdbcTemplate;

import java.nio.file.Files;
import java.nio.file.Path;
import java.sql.Timestamp;
import java.time.Duration;
import java.time.Instant;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class StorageServiceTest extends TestSupport {

    private static final byte[] PNG = {(byte) 0x89, 'P', 'N', 'G', 1, 2, 3, 4};

    @Autowired
    StorageService storage;
    @Autowired
    StoredImageRepository images;
    @Autowired
    TemplateRepository templates;
    @Autowired
    JdbcTemplate jdbc;
    @Value("${app.storage.dir}")
    Path directory;

    private String storeTwoDaysAgo() {
        String key = storage.store(PNG).key();
        jdbc.update("update stored_images set created_at = ? where image_key = ?",
                Timestamp.from(Instant.now().minus(Duration.ofDays(2))), key);
        return key;
    }

    @Test
    void imagesAreKeptInTheDatabaseSoARestartDoesNotLoseThem() {
        byte[] large = new byte[1024 * 1024];
        System.arraycopy(PNG, 0, large, 0, PNG.length);
        String key = storage.store(large).key();

        assertThat(images.existsById(key)).isTrue();
        assertThat(directory.resolve(key)).doesNotExist();
        assertThat(storage.exists(key)).isTrue();
        assertThat(storage.load(key)).hasValueSatisfying(bytes -> assertThat(bytes).isEqualTo(large));
    }

    @Test
    void imagesOfOlderVersionsAreStillReadFromTheDirectory() throws Exception {
        String key = UUID.randomUUID() + ".png";
        Files.createDirectories(directory);
        Files.write(directory.resolve(key), PNG);

        assertThat(storage.exists(key)).isTrue();
        assertThat(storage.load(key)).hasValueSatisfying(bytes -> assertThat(bytes).isEqualTo(PNG));
    }

    @Test
    void imagesCannotFillUpTheWholeDatabase() {
        long roomForOneMore = images.totalBytes() + PNG.length;
        StorageService small = new StorageService(images, directory.toString(), 1024, roomForOneMore);

        small.store(PNG);
        assertThatThrownBy(() -> small.store(PNG)).hasMessageContaining("no space left");
    }

    @Test
    void onlyOldImagesWithoutATemplateAreDeleted() {
        String abandoned = storeTwoDaysAgo();
        String used = storeTwoDaysAgo();
        String justUploaded = storage.store(PNG).key();
        Template template = templates.findAll().get(0);
        template.setImageKey(used);
        templates.save(template);

        storage.purgeUnused();

        assertThat(storage.exists(abandoned)).isFalse();
        assertThat(storage.exists(used)).isTrue();
        assertThat(storage.exists(justUploaded)).isTrue();
    }
}
