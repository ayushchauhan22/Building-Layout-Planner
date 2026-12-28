package com.college.building.building;

import com.college.building.auth.CurrentUser;
import com.college.building.project.ProjectDetailResponse;
import com.college.building.project.ProjectService;
import jakarta.validation.Valid;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

@RestController
public class BuildingController {

    private final BuildingService buildingService;
    private final ProjectService projectService;
    private final CurrentUser currentUser;

    public BuildingController(BuildingService buildingService, ProjectService projectService, CurrentUser currentUser) {
        this.buildingService = buildingService;
        this.projectService = projectService;
        this.currentUser = currentUser;
    }

    @PutMapping("/api/projects/{projectId}/layout")
    public ProjectDetailResponse saveLayout(@PathVariable Long projectId, @Valid @RequestBody SaveLayoutRequest request) {
        buildingService.saveLayout(projectId, request, currentUser.get());
        return projectService.getProjectDetail(projectId, currentUser.get());
    }
}
