package com.college.building.building;

import com.college.building.template.TemplateService;
import com.college.building.template.TemplateSnapshot;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.CommandLineRunner;
import org.springframework.core.annotation.Order;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionTemplate;

import java.util.List;

/**
 * One-off, idempotent: buildings saved before snapshots existed follow their template live. Give each of them a
 * snapshot of the template as it is today, so from now on later template edits never change them silently.
 */
@Component
@Order(3)
public class DistributionSnapshotMigrator implements CommandLineRunner {

    private static final Logger log = LoggerFactory.getLogger(DistributionSnapshotMigrator.class);

    private final TemplateDistributionRepository distributions;
    private final TemplateService templateService;
    private final TransactionTemplate transaction;

    public DistributionSnapshotMigrator(TemplateDistributionRepository distributions, TemplateService templateService,
                                        TransactionTemplate transaction) {
        this.distributions = distributions;
        this.templateService = templateService;
        this.transaction = transaction;
    }

    @Override
    public void run(String... args) {
        List<Long> ids = distributions.findBySnapshotJsonIsNull().stream().map(TemplateDistribution::getId).toList();
        for (Long id : ids) {
            try {
                transaction.executeWithoutResult(status -> distributions.findById(id).ifPresent(d -> {
                    TemplateSnapshot snapshot = templateService.snapshotOf(d.getTemplate());
                    d.setSnapshotJson(templateService.toJson(snapshot));
                    distributions.save(d);
                }));
            } catch (RuntimeException ex) {
                log.warn("Could not create a snapshot for distribution {}: {}", id, ex.getMessage());
            }
        }
        if (!ids.isEmpty()) {
            log.info("Created template snapshots for {} existing building(s)", ids.size());
        }
    }
}
