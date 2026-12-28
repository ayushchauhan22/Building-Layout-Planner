package com.college.building.project;

public record ElementResponse(
        Long id,
        String type,
        String name,
        double positionX,
        double positionZ,
        double rotation,
        double width,
        double length,
        Integer levels,
        Double levelHeight
) {

    public static ElementResponse of(SiteElement e) {
        return new ElementResponse(e.getId(), e.getType(), e.getName(), e.getPositionX(), e.getPositionZ(),
                e.getRotation(), e.getWidth(), e.getLength(), e.getLevels(), e.getLevelHeight());
    }
}
