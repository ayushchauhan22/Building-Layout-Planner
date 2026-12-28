package com.college.building.template;

/**
 * The shape of a template at the moment a building was placed (or last updated on purpose).
 * Buildings render from this snapshot, so editing a template later never silently changes an existing project:
 * the user sees "template updated" and chooses to update the building.
 */
public record TemplateSnapshot(
        Integer revision,
        String name,
        String type,
        String color,
        double width,
        double length,
        double floorHeight,
        int maxFloors,
        // null = a plain rectangle template (width x length) that has no floor-plan geometry
        GeometryDto geometry
) {
}
