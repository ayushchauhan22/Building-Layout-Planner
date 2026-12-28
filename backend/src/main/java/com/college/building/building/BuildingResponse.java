package com.college.building.building;

import com.college.building.template.TemplateSnapshot;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;

import java.util.List;

/** A saved building as the planner needs it. Templates are referenced by id; the client loads them separately. */
public record BuildingResponse(
        Long id,
        String name,
        double positionX,
        double positionY,
        double positionZ,
        // degrees, any angle in [0, 360)
        double rotation,
        int numberOfFloors,
        double floorHeight,
        // apartments on each floor; the mix percentages apply to every floor
        int unitsPerFloor,
        List<Share> distribution
) {

    /** snapshot = the template as it was when this building was placed; null only for rows not yet migrated. */
    public record Share(Long templateId, int percentage, TemplateSnapshot snapshot) {
    }

    public static BuildingResponse of(Building b, ObjectMapper json) {
        return new BuildingResponse(b.getId(), b.getName(), b.getPositionX(), b.getPositionY(), b.getPositionZ(),
                b.getRotation(), b.getNumberOfFloors(), b.getFloorHeight(), b.getUnitsPerFloor(),
                b.getDistribution().stream()
                        .map(d -> new Share(d.getTemplate().getId(), d.getPercentage(), parse(d.getSnapshotJson(), json)))
                        .toList());
    }

    private static TemplateSnapshot parse(String text, ObjectMapper json) {
        if (text == null) {
            return null;
        }
        try {
            return json.readValue(text, TemplateSnapshot.class);
        } catch (JsonProcessingException ex) {
            return null; // a broken snapshot falls back to the live template instead of breaking the project
        }
    }
}
