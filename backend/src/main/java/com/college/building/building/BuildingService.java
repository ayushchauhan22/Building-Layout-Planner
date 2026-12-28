package com.college.building.building;

import com.college.building.project.Project;
import com.college.building.project.ProjectService;
import com.college.building.project.Site;
import com.college.building.project.SiteElement;
import com.college.building.template.TemplateSnapshot;
import com.college.building.template.Template;
import com.college.building.template.TemplateService;
import com.college.building.user.User;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDateTime;
import java.util.HashSet;
import java.util.Set;

@Service
public class BuildingService {

    private final ProjectService projectService;
    private final TemplateService templateService;

    public BuildingService(ProjectService projectService, TemplateService templateService) {
        this.projectService = projectService;
        this.templateService = templateService;
    }

    // Saving replaces the project's site size and all of its buildings with the submitted layout
    @Transactional
    public void saveLayout(Long projectId, SaveLayoutRequest request, User currentUser) {
        Project project = projectService.findProjectOwnedByUser(projectId, currentUser);

        // Validate everything before touching the stored layout
        for (SaveLayoutRequest.BuildingData data : request.buildings()) {
            validateMix(data);
        }

        if (project.getSite() == null) {
            Site site = new Site();
            site.setProject(project);
            project.setSite(site);
        }
        project.getSite().setWidth(request.siteWidth());
        project.getSite().setLength(request.siteLength());

        project.getBuildings().clear();
        for (SaveLayoutRequest.BuildingData data : request.buildings()) {
            project.getBuildings().add(toBuilding(data, project, currentUser));
        }

        project.getElements().clear();
        if (request.elements() != null) {
            for (SaveLayoutRequest.ElementData data : request.elements()) {
                project.getElements().add(toElement(data, project));
            }
        }
        project.setUpdatedAt(LocalDateTime.now());
    }

    private SiteElement toElement(SaveLayoutRequest.ElementData data, Project project) {
        SiteElement element = new SiteElement();
        element.setProject(project);
        element.setType(data.type());
        boolean basement = SiteElement.BASEMENT.equals(data.type());
        element.setName(data.name() == null || data.name().isBlank() ? (basement ? "Basement" : "Parking") : data.name().trim());
        element.setPositionX(data.positionX());
        element.setPositionZ(data.positionZ());
        element.setRotation(data.rotation());
        element.setWidth(data.width());
        element.setLength(data.length());
        element.setLevels(basement ? (data.levels() == null ? 1 : data.levels()) : null);
        element.setLevelHeight(basement ? (data.levelHeight() == null ? 3.2 : data.levelHeight()) : null);
        return element;
    }

    // The mix must be a clean 100 % split with no repeated template (the UI blocks saving too; this is the real check)
    private void validateMix(SaveLayoutRequest.BuildingData data) {
        int total = 0;
        Set<Long> seen = new HashSet<>();
        for (SaveLayoutRequest.DistributionData item : data.distribution()) {
            if (!seen.add(item.templateId())) {
                throw new IllegalArgumentException("Building '" + data.name() + "' lists the same template twice");
            }
            total += item.percentage();
        }
        if (total != 100) {
            throw new IllegalArgumentException(
                    "Apartment mix of '" + data.name() + "' totals " + total + "%, it must be exactly 100%");
        }
    }

    private Building toBuilding(SaveLayoutRequest.BuildingData data, Project project, User user) {
        Building building = new Building();
        building.setProject(project);
        building.setName(data.name().trim());
        // The building's main template is the first of its mix; every template must be visible to this user
        building.setTemplate(templateService.requireVisible(user, data.distribution().get(0).templateId()));
        building.setPositionX(data.positionX());
        building.setPositionY(data.positionY());
        building.setPositionZ(data.positionZ());
        building.setRotation(data.rotation());
        building.setNumberOfFloors(data.numberOfFloors());
        building.setFloorHeight(data.floorHeight());
        building.setUnitsPerFloor(data.unitsPerFloor());

        for (SaveLayoutRequest.DistributionData item : data.distribution()) {
            Template template = templateService.requireVisible(user, item.templateId());
            TemplateDistribution distribution = new TemplateDistribution();
            distribution.setBuilding(building);
            distribution.setTemplate(template);
            distribution.setPercentage(item.percentage());
            TemplateSnapshot snapshot = item.snapshot() != null
                    ? templateService.sanitise(item.snapshot())
                    : templateService.snapshotOf(template);
            distribution.setSnapshotJson(templateService.toJson(snapshot));
            building.getDistribution().add(distribution);
        }
        return building;
    }
}
