package com.college.building.template;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.CommandLineRunner;
import org.springframework.core.annotation.Order;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionTemplate;

import java.util.List;

/**
 * One-off, idempotent migration: templates saved by the old version hold the floor-plan image as a data URL
 * inside the row. Move those blobs into file storage and keep only the key in the database.
 */
@Component
@Order(1)
public class TemplateImageMigrator implements CommandLineRunner {

    private static final Logger log = LoggerFactory.getLogger(TemplateImageMigrator.class);

    private final TemplateRepository templates;
    private final TemplateService service;
    private final TransactionTemplate transaction;

    public TemplateImageMigrator(TemplateRepository templates, TemplateService service, TransactionTemplate transaction) {
        this.templates = templates;
        this.service = service;
        this.transaction = transaction;
    }

    @Override
    public void run(String... args) {
        List<Long> ids = templates.findByFloorPlanImageStartingWith("data:").stream().map(Template::getId).toList();
        for (Long id : ids) {
            try {
                transaction.executeWithoutResult(status -> templates.findById(id).ifPresent(template -> {
                    template.setImageKey(service.storeDataUrl(template.getFloorPlanImage()));
                    template.setFloorPlanImage(null);
                    templates.save(template);
                }));
            } catch (RuntimeException ex) {
                // A broken image must not stop the application; the template just loses its picture
                log.warn("Could not migrate the image of template {}: {}", id, ex.getMessage());
            }
        }
        if (!ids.isEmpty()) {
            log.info("Migrated {} template image(s) from the database to file storage", ids.size());
        }
    }
}
