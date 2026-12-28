package com.college.building.template;

import java.time.Instant;
import java.time.ZoneId;
import java.util.List;

public record TemplateResponse(
        Long id,
        String name,
        String type,
        String description,
        int bedrooms,
        int bathrooms,
        double area,
        double width,
        double length,
        double floorHeight,
        String color,
        int maxFloors,
        // the uploaded image (file key) or, for the seeded templates, a static path served by the frontend
        String imageKey,
        String floorPlanImage,
        boolean editable,
        Instant createdAt,
        Instant updatedAt,
        // increases with every edit; placed buildings keep the revision they were placed with
        int revision,
        // "default-2bhk" ... for the built-in templates, otherwise null
        String systemKey,
        GeometryResponse geometry,
        // what the current user may do with it (the server enforces the same rules)
        boolean archived,
        int usageCount,
        boolean deletable,
        boolean archivable
) {

    public record GeometryResponse(
            double[][] outline,
            double[][] walls,
            List<GeometryDto.Room> rooms,
            Double scaleMetersPerPixel,
            Integer imageWidthPx,
            Integer imageHeightPx,
            GeometryDto.Calibration calibration,
            String extractionStatus,
            String dimensionsStatus,
            Double confidence,
            Integer version,
            String units
    ) {
    }

    static Instant toInstant(java.time.LocalDateTime value) {
        return value == null ? null : value.atZone(ZoneId.systemDefault()).toInstant();
    }
}
