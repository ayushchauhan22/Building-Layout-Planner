package com.college.building.template;

import com.college.building.building.BuildingRepository;
import com.college.building.building.TemplateDistributionRepository;
import com.college.building.exception.ResourceNotFoundException;
import com.college.building.exception.UnauthorizedAccessException;
import com.college.building.storage.StorageService;
import com.college.building.user.User;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Pageable;
import org.springframework.data.domain.Sort;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.Base64;
import java.util.Collection;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.function.Function;
import java.util.stream.Collectors;

@Service
public class TemplateService {

    private static final int MAX_PAGE_SIZE = 100;
    private static final Set<String> SORTS = Set.of("name", "newest", "area");

    private final TemplateRepository templates;
    private final FloorPlanGeometryRepository geometries;
    private final TemplateDistributionRepository distributions;
    private final BuildingRepository buildings;
    private final StorageService storage;
    private final ObjectMapper json;

    public TemplateService(TemplateRepository templates, FloorPlanGeometryRepository geometries,
                           TemplateDistributionRepository distributions, BuildingRepository buildings, StorageService storage,
                           ObjectMapper json) {
        this.templates = templates;
        this.geometries = geometries;
        this.distributions = distributions;
        this.buildings = buildings;
        this.storage = storage;
        this.json = json;
    }

    @Transactional(readOnly = true)
    public PageResponse<TemplateResponse> search(User user, int page, int size, String query, String category, String sort, boolean archivedOnly) {
        String pattern = "%" + (query == null ? "" : query.trim().toLowerCase()) + "%";
        String cat = category == null || category.equalsIgnoreCase("All") ? "" : category;
        Pageable pageable = PageRequest.of(Math.max(0, page), Math.min(Math.max(1, size), MAX_PAGE_SIZE), sortFor(sort));

        var result = templates.search(user.getId(), cat, pattern, archivedOnly, pageable);
        Map<Long, FloorPlanGeometry> geometryById = geometriesFor(result.getContent());
        Map<Long, Long> usage = usageFor(result.getContent());
        return PageResponse.of(result.map(t -> toResponse(t, geometryById.get(t.getId()), user, usage.getOrDefault(t.getId(), 0L))));
    }

    @Transactional(readOnly = true)
    public List<TemplateResponse> byIds(User user, Collection<Long> ids) {
        if (ids.isEmpty()) {
            return List.of();
        }
        List<Template> found = templates.findVisibleByIds(ids, user.getId());
        Map<Long, FloorPlanGeometry> geometryById = geometriesFor(found);
        Map<Long, Long> usage = usageFor(found);
        return found.stream().map(t -> toResponse(t, geometryById.get(t.getId()), user, usage.getOrDefault(t.getId(), 0L))).toList();
    }

    @Transactional(readOnly = true)
    public List<String> categories(User user) {
        return templates.findCategories(user.getId());
    }

    @Transactional(readOnly = true)
    public TemplateResponse get(User user, Long id) {
        Template template = visibleOrThrow(user, id);
        return toResponse(template, geometries.findByTemplateId(id).orElse(null), user, distributions.countByTemplateId(id));
    }

    /** Which buildings (and projects) use a template: the explanation shown instead of a bare "cannot delete". */
    @Transactional(readOnly = true)
    public TemplateUsage usage(User user, Long id) {
        return usageOf(visibleOrThrow(user, id));
    }

    private TemplateUsage usageOf(Template template) {
        Map<Long, TemplateUsage.ProjectUsage> byProject = new java.util.LinkedHashMap<>();
        for (Object[] row : distributions.usageOf(template.getId())) {
            Long projectId = (Long) row[0];
            byProject.computeIfAbsent(projectId, k -> new TemplateUsage.ProjectUsage(projectId, (String) row[1], new java.util.ArrayList<>()))
                    .buildings().add((String) row[2]);
        }
        int count = byProject.values().stream().mapToInt(p -> p.buildings().size()).sum();
        return new TemplateUsage(count, List.copyOf(byProject.values()));
    }

    @Transactional
    public TemplateResponse create(User user, TemplateRequest request) {
        Template template = new Template();
        template.setOwner(user);
        return save(user, template, request);
    }

    @Transactional
    public TemplateResponse update(User user, Long id, TemplateRequest request) {
        return save(user, editableOrThrow(user, id), request);
    }

    /**
     * Deletes a template. Allowed only for the owner, never for built-in / shared templates, and never while a saved
     * building still references it (that would leave a broken reference): the conflict says which buildings use it and
     * offers archiving as the safe alternative.
     */
    @Transactional
    public void delete(User user, Long id) {
        Template template = manageableOrThrow(user, id, "deleted");
        TemplateUsage usage = usageOf(template);
        if (usage.count() > 0 || buildings.existsByTemplateId(id)) {
            throw new IllegalStateException("\"" + template.getName() + "\" is used by " + usage.describe()
                    + " and cannot be deleted. Archive it instead: it disappears from the library and the pickers, "
                    + "and the buildings that already use it keep their copy.");
        }
        geometries.deleteByTemplateId(id);
        templates.delete(template);
    }

    /** Hides a template from the library and the pickers without touching the buildings that use it. */
    @Transactional
    public TemplateResponse archive(User user, Long id) {
        Template template = manageableOrThrow(user, id, "archived");
        template.setArchived(true);
        Template saved = templates.save(template);
        return toResponse(saved, geometries.findByTemplateId(id).orElse(null), user, distributions.countByTemplateId(id));
    }

    @Transactional
    public TemplateResponse restore(User user, Long id) {
        Template template = manageableOrThrow(user, id, "restored");
        template.setArchived(false);
        Template saved = templates.save(template);
        return toResponse(saved, geometries.findByTemplateId(id).orElse(null), user, distributions.countByTemplateId(id));
    }

    // the same rule for delete / archive / restore: visible, owned by the caller, and not a built-in template
    private Template manageableOrThrow(User user, Long id, String verb) {
        Template template = visibleOrThrow(user, id);
        if (template.getSystemKey() != null) {
            throw new UnauthorizedAccessException("Built-in templates cannot be " + verb);
        }
        if (template.getOwner() == null) {
            throw new UnauthorizedAccessException("Shared templates cannot be " + verb + ": only the owner of a template can do that");
        }
        return template;
    }

    /** The built-in 2 / 3 / 4 BHK templates (the planner's Tower uses the 2 BHK). */
    @Transactional(readOnly = true)
    public List<TemplateResponse> defaults(User user) {
        List<Template> found = templates.findBySystemKeyIsNotNullOrderBySystemKey();
        Map<Long, FloorPlanGeometry> geometryById = geometriesFor(found);
        Map<Long, Long> usage = usageFor(found);
        return found.stream().map(t -> toResponse(t, geometryById.get(t.getId()), user, usage.getOrDefault(t.getId(), 0L))).toList();
    }

    /** Snapshot of a template as it is right now (see TemplateSnapshot). */
    @Transactional(readOnly = true)
    public TemplateSnapshot snapshotOf(Template t) {
        FloorPlanGeometry g = geometries.findByTemplateId(t.getId()).orElse(null);
        GeometryDto geometry = null;
        if (g != null) {
            TemplateResponse.GeometryResponse r = toGeometryResponse(g);
            geometry = new GeometryDto(r.outline(), r.walls(), r.rooms(), r.scaleMetersPerPixel(), r.imageWidthPx(),
                    r.imageHeightPx(), r.calibration(), r.extractionStatus(), r.confidence(), r.dimensionsStatus());
        }
        return new TemplateSnapshot(t.getRevision(), t.getName(), t.getType(), t.getColor(), t.getWidth(), t.getLength(),
                t.getFloorHeight(), t.getMaxFloors(), geometry);
    }

    /** Validates / normalises a snapshot sent by the client (the client is never trusted). */
    public TemplateSnapshot sanitise(TemplateSnapshot s) {
        if (s.width() < 2 || s.width() > 200 || s.length() < 2 || s.length() > 200) {
            throw new IllegalArgumentException("The template snapshot has an impossible size");
        }
        GeometryDto geometry = null;
        double width = s.width();
        double length = s.length();
        if (s.geometry() != null) {
            GeometryRules.Normalised n = GeometryRules.normalise(s.geometry());
            width = n.width();
            length = n.length();
            GeometryDto g = s.geometry();
            geometry = new GeometryDto(n.outline(), n.walls(), n.rooms(), g.scaleMetersPerPixel(), g.imageWidthPx(),
                    g.imageHeightPx(), g.calibration(), g.extractionStatus(), g.confidence(), g.dimensionsStatus());
        }
        return new TemplateSnapshot(s.revision(), clip(s.name(), 120), clip(s.type(), 40), s.color() == null ? "#7c8cf8" : clip(s.color(), 9),
                width, length, Math.min(20, Math.max(1, s.floorHeight())), Math.min(200, Math.max(1, s.maxFloors())), geometry);
    }

    private static String clip(String value, int max) {
        return value == null ? "" : value.length() > max ? value.substring(0, max) : value;
    }

    public String toJson(TemplateSnapshot snapshot) {
        try {
            return json.writeValueAsString(snapshot);
        } catch (JsonProcessingException ex) {
            throw new IllegalStateException(ex);
        }
    }

    /** Used by project saving: a building may only reference templates the user is allowed to see. */
    public Template requireVisible(User user, Long id) {
        return visibleOrThrow(user, id);
    }

    // ------------------------------------------------------------------------------------------------

    private TemplateResponse save(User user, Template template, TemplateRequest request) {
        template.setName(request.name().trim());
        template.setType(request.type().trim());
        template.setDescription(request.description());
        template.setBedrooms(request.bedrooms());
        template.setBathrooms(request.bathrooms());
        template.setFloorHeight(request.floorHeight());
        template.setColor(request.color() == null ? "#7c8cf8" : request.color());
        template.setMaxFloors(request.maxFloors());
        applyImage(template, request);

        GeometryRules.Normalised normalised = request.geometry() == null ? null : GeometryRules.normalise(request.geometry());
        if (normalised != null) {
            template.setWidth(normalised.width());
            template.setLength(normalised.length());
            template.setArea(normalised.area());
        } else {
            template.setWidth(request.width());
            template.setLength(request.length());
            template.setArea(round(request.width() * request.length()));
        }
        template.setRevision(template.getId() == null ? 1 : template.getRevision() + 1);
        Template saved = templates.save(template);

        FloorPlanGeometry geometry = null;
        if (normalised != null) {
            geometry = geometries.findByTemplateId(saved.getId()).orElseGet(FloorPlanGeometry::new);
            geometry.setTemplate(saved);
            geometry.setVersion(geometry.getVersion() == null ? 1 : geometry.getVersion() + 1);
            writeGeometry(geometry, request.geometry(), normalised);
            geometry = geometries.save(geometry);
        } else {
            geometries.deleteByTemplateId(saved.getId());
        }
        return toResponse(saved, geometry, user, distributions.countByTemplateId(saved.getId()));
    }

    private void applyImage(Template template, TemplateRequest request) {
        String key = request.imageKey();
        String legacy = request.floorPlanImage();

        if (key != null && !key.isBlank()) {
            if (!storage.exists(key)) {
                throw new IllegalArgumentException("The uploaded image was not found, please upload it again");
            }
            template.setImageKey(key);
            template.setFloorPlanImage(null);
        } else if (legacy != null && legacy.startsWith("data:")) {
            template.setImageKey(storeDataUrl(legacy));
            template.setFloorPlanImage(null);
        } else if (legacy != null && !legacy.isBlank()) {
            // Only static paths shipped with the frontend are accepted, never arbitrary external URLs
            if (!legacy.startsWith("/templates/")) {
                throw new IllegalArgumentException("Unsupported image reference");
            }
            template.setFloorPlanImage(legacy);
            template.setImageKey(null);
        } else if (request.imageKey() == null && template.getId() == null) {
            template.setImageKey(null);
            template.setFloorPlanImage(null);
        }
        // on update with neither field: keep the existing image
    }

    /** Converts a data URL to a stored file and returns its key (also used by the startup migration). */
    public String storeDataUrl(String dataUrl) {
        int comma = dataUrl.indexOf(',');
        if (comma < 0 || !dataUrl.substring(0, comma).contains(";base64")) {
            throw new IllegalArgumentException("Unsupported image data");
        }
        try {
            return storage.store(Base64.getDecoder().decode(dataUrl.substring(comma + 1))).key();
        } catch (IllegalArgumentException ex) {
            throw new IllegalArgumentException("The image could not be read: " + ex.getMessage());
        }
    }

    private void writeGeometry(FloorPlanGeometry geometry, GeometryDto dto, GeometryRules.Normalised normalised) {
        try {
            geometry.setOutlineJson(json.writeValueAsString(normalised.outline()));
            geometry.setWallsJson(json.writeValueAsString(normalised.walls()));
            geometry.setRoomsJson(json.writeValueAsString(normalised.rooms()));
            geometry.setCalibrationJson(dto.calibration() == null ? null : json.writeValueAsString(dto.calibration()));
        } catch (JsonProcessingException ex) {
            throw new IllegalStateException(ex);
        }
        geometry.setScaleMetersPerPixel(dto.scaleMetersPerPixel());
        geometry.setImageWidthPx(dto.imageWidthPx());
        geometry.setImageHeightPx(dto.imageHeightPx());
        geometry.setExtractionStatus(dto.extractionStatus() == null ? "MANUAL" : dto.extractionStatus());
        geometry.setDimensionsStatus("ESTIMATED".equals(dto.dimensionsStatus()) ? "ESTIMATED" : "CONFIRMED");
        geometry.setConfidence(dto.confidence());
    }

    private Map<Long, Long> usageFor(List<Template> list) {
        if (list.isEmpty()) {
            return Map.of();
        }
        Map<Long, Long> counts = new java.util.HashMap<>();
        for (Object[] row : distributions.countByTemplateIds(list.stream().map(Template::getId).toList())) {
            counts.put((Long) row[0], (Long) row[1]);
        }
        return counts;
    }

    private TemplateResponse toResponse(Template t, FloorPlanGeometry geometry, User user, long usageCount) {
        boolean editable = t.getOwner() != null && t.getOwner().getId().equals(user.getId());
        boolean manageable = editable && t.getSystemKey() == null;
        return new TemplateResponse(t.getId(), t.getName(), t.getType(), t.getDescription(), t.getBedrooms(),
                t.getBathrooms(), t.getArea(), t.getWidth(), t.getLength(), t.getFloorHeight(), t.getColor(),
                t.getMaxFloors(), t.getImageKey(), legacyImage(t), editable,
                TemplateResponse.toInstant(t.getCreatedAt()), TemplateResponse.toInstant(t.getUpdatedAt()),
                t.getRevision(), t.getSystemKey(),
                geometry == null ? null : toGeometryResponse(geometry),
                t.isArchived(), (int) usageCount, manageable && usageCount == 0, manageable);
    }

    // Rows written before the migration may still hold a data URL; never send those over the wire
    private static String legacyImage(Template t) {
        String image = t.getFloorPlanImage();
        return image != null && image.startsWith("data:") ? null : image;
    }

    private TemplateResponse.GeometryResponse toGeometryResponse(FloorPlanGeometry g) {
        try {
            return new TemplateResponse.GeometryResponse(
                    json.readValue(g.getOutlineJson(), double[][].class),
                    g.getWallsJson() == null ? new double[0][] : json.readValue(g.getWallsJson(), double[][].class),
                    g.getRoomsJson() == null ? List.<GeometryDto.Room>of()
                            : json.readValue(g.getRoomsJson(), new TypeReference<List<GeometryDto.Room>>() { })
                            .stream().filter(r -> r.polygon() != null).toList(), // rooms from before room polygons existed
                    g.getScaleMetersPerPixel(), g.getImageWidthPx(), g.getImageHeightPx(),
                    g.getCalibrationJson() == null ? null : json.readValue(g.getCalibrationJson(), GeometryDto.Calibration.class),
                    g.getExtractionStatus(), g.getDimensionsStatus() == null ? "CONFIRMED" : g.getDimensionsStatus(),
                    g.getConfidence(), g.getVersion(), "m");
        } catch (JsonProcessingException ex) {
            throw new IllegalStateException("Stored geometry is corrupt", ex);
        }
    }

    private Map<Long, FloorPlanGeometry> geometriesFor(List<Template> list) {
        if (list.isEmpty()) {
            return Map.of();
        }
        List<Long> ids = list.stream().map(Template::getId).toList();
        return geometries.findByTemplateIdIn(ids).stream()
                .collect(Collectors.toMap(g -> g.getTemplate().getId(), Function.identity()));
    }

    private Template visibleOrThrow(User user, Long id) {
        Template template = templates.findById(id).orElseThrow(() -> new ResourceNotFoundException("Template not found"));
        boolean visible = template.getOwner() == null || template.getOwner().getId().equals(user.getId());
        if (!visible) {
            throw new ResourceNotFoundException("Template not found");
        }
        return template;
    }

    private Template editableOrThrow(User user, Long id) {
        Template template = visibleOrThrow(user, id);
        if (template.getOwner() == null) {
            throw new UnauthorizedAccessException("Shared templates cannot be changed");
        }
        return template;
    }

    private static Sort sortFor(String sort) {
        String key = sort != null && SORTS.contains(sort) ? sort : "name";
        return switch (key) {
            case "newest" -> Sort.by(Sort.Direction.DESC, "createdAt").and(Sort.by("id"));
            case "area" -> Sort.by("area").and(Sort.by("id"));
            default -> Sort.by("name").and(Sort.by("id"));
        };
    }

    private static double round(double value) {
        return Math.round(value * 1000.0) / 1000.0;
    }
}
