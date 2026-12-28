package com.college.building.template;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.CommandLineRunner;
import org.springframework.core.annotation.Order;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionTemplate;

import java.util.ArrayList;
import java.util.List;

/**
 * Makes sure the built-in 2 / 3 / 4 BHK templates exist - exactly once, however often the application starts.
 * Each one has a stable systemKey; an existing shared template with the same name (created by an older version)
 * is adopted instead of duplicated. They carry real geometry (outline, internal walls, rooms) so they are never
 * a "mystery rectangle" in 3D.
 */
@Component
@Order(2)
public class TemplateSeeder implements CommandLineRunner {

    private static final Logger log = LoggerFactory.getLogger(TemplateSeeder.class);

    private record Room(String name, String type, double x, double y, double w, double l) {
    }

    private record Default(String key, String name, String type, int bedrooms, int bathrooms, double width, double length,
                           String color, String image, String description, List<Room> rooms, double[][] walls) {
    }

    private static final List<Default> DEFAULTS = List.of(
            new Default("default-2bhk", "2 BHK Apartment", "2 BHK", 2, 2, 9, 9, "#8fa8e8", "/templates/2bhk.svg",
                    "Two bedrooms, living room and kitchen.",
                    List.of(new Room("Bedroom 1", "BEDROOM", 0, 0, 4, 4), new Room("Bath", "BATHROOM", 4, 0, 2, 4),
                            new Room("Kitchen", "KITCHEN", 6, 0, 3, 4), new Room("Living", "LIVING", 0, 4, 6, 5),
                            new Room("Bedroom 2", "BEDROOM", 6, 4, 3, 5)),
                    new double[][]{{4, 0, 4, 4}, {6, 0, 6, 9}, {0, 4, 9, 4}}),
            new Default("default-3bhk", "3 BHK Apartment", "3 BHK", 3, 3, 11, 9, "#b79ae0", "/templates/3bhk.svg",
                    "Three bedrooms with a larger living room.",
                    List.of(new Room("Bedroom 1", "BEDROOM", 0, 0, 4, 4), new Room("Bath", "BATHROOM", 4, 0, 2, 4),
                            new Room("Kitchen", "KITCHEN", 6, 0, 5, 4), new Room("Living", "LIVING", 0, 4, 6, 5),
                            new Room("Bedroom 2", "BEDROOM", 6, 4, 5, 2.5), new Room("Bedroom 3", "BEDROOM", 6, 6.5, 5, 2.5)),
                    new double[][]{{4, 0, 4, 4}, {6, 0, 6, 9}, {0, 4, 11, 4}, {6, 6.5, 11, 6.5}}),
            new Default("default-4bhk", "4 BHK Apartment", "4 BHK", 4, 4, 13, 9, "#e3a1c0", "/templates/4bhk.svg",
                    "Four bedrooms for large families.",
                    List.of(new Room("Bedroom 1", "BEDROOM", 0, 0, 4, 4), new Room("Bath", "BATHROOM", 4, 0, 2, 4),
                            new Room("Bedroom 2", "BEDROOM", 6, 0, 4, 4), new Room("Kitchen", "KITCHEN", 10, 0, 3, 4),
                            new Room("Living", "LIVING", 0, 4, 6, 5), new Room("Bedroom 3", "BEDROOM", 6, 4, 4, 5),
                            new Room("Bedroom 4", "BEDROOM", 10, 4, 3, 5)),
                    new double[][]{{4, 0, 4, 4}, {6, 0, 6, 9}, {10, 0, 10, 9}, {0, 4, 13, 4}}));

    private final TemplateRepository templates;
    private final FloorPlanGeometryRepository geometries;
    private final ObjectMapper json;
    private final TransactionTemplate transaction;

    public TemplateSeeder(TemplateRepository templates, FloorPlanGeometryRepository geometries, ObjectMapper json,
                          TransactionTemplate transaction) {
        this.templates = templates;
        this.geometries = geometries;
        this.json = json;
        this.transaction = transaction;
    }

    @Override
    public void run(String... args) {
        for (Default d : DEFAULTS) {
            try {
                transaction.executeWithoutResult(status -> ensure(d));
            } catch (RuntimeException ex) {
                log.warn("Could not seed {}: {}", d.key(), ex.getMessage());
            }
        }
    }

    private void ensure(Default d) {
        Template template = templates.findBySystemKey(d.key())
                // a shared template of the same name made by an older version is adopted, never duplicated
                .or(() -> templates.findFirstByOwnerIsNullAndNameAndSystemKeyIsNull(d.name()))
                .orElseGet(() -> {
                    Template created = new Template();
                    created.setName(d.name());
                    created.setType(d.type());
                    created.setBedrooms(d.bedrooms());
                    created.setBathrooms(d.bathrooms());
                    created.setFloorHeight(3);
                    created.setMaxFloors(20);
                    created.setColor(d.color());
                    created.setFloorPlanImage(d.image());
                    created.setDescription(d.description());
                    created.setRevision(1);
                    return created;
                });

        template.setSystemKey(d.key());
        template.setWidth(d.width());
        template.setLength(d.length());
        template.setArea(d.width() * d.length());
        Template saved = templates.save(template);

        if (geometries.findByTemplateId(saved.getId()).isEmpty()) {
            geometries.save(geometryFor(saved, d));
        }
    }

    private FloorPlanGeometry geometryFor(Template template, Default d) {
        double[][] outline = {{0, 0}, {d.width(), 0}, {d.width(), d.length()}, {0, d.length()}};
        List<GeometryDto.Room> rooms = new ArrayList<>();
        int index = 1;
        for (Room r : d.rooms()) {
            double[][] polygon = {{r.x(), r.y()}, {r.x() + r.w(), r.y()}, {r.x() + r.w(), r.y() + r.l()}, {r.x(), r.y() + r.l()}};
            rooms.add(new GeometryDto.Room("r" + index++, r.name(), r.type(), polygon, r.w() * r.l(), r.w(), r.l(), null, null));
        }
        FloorPlanGeometry g = new FloorPlanGeometry();
        g.setTemplate(template);
        try {
            g.setOutlineJson(json.writeValueAsString(outline));
            g.setWallsJson(json.writeValueAsString(d.walls()));
            g.setRoomsJson(json.writeValueAsString(rooms));
        } catch (JsonProcessingException ex) {
            throw new IllegalStateException(ex);
        }
        g.setExtractionStatus("BUILT_IN");
        g.setDimensionsStatus("CONFIRMED");
        g.setVersion(1);
        return g;
    }
}
