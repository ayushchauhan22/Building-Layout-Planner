package com.college.building.project;

import java.time.Instant;

public record ProjectSummaryResponse(
        Long id,
        String name,
        // UTC instant (ISO-8601 with Z). null when the project has no usable timestamp (very old rows).
        Instant updatedAt,
        Instant createdAt,
        int buildingCount,
        int floorCount,
        double siteWidth,
        double siteLength
) {
}
