package com.college.building.project;

import com.college.building.building.BuildingResponse;

import java.time.Instant;
import java.util.List;

public record ProjectDetailResponse(
        Long id,
        String name,
        double siteWidth,
        double siteLength,
        // null when the project has never been saved/updated: the UI must show an honest fallback, not 1970
        Instant updatedAt,
        List<BuildingResponse> buildings,
        List<ElementResponse> elements
) {
}
