package com.college.building.project;

import com.college.building.building.Building;
import com.college.building.building.BuildingResponse;
import com.college.building.exception.ResourceNotFoundException;
import com.college.building.user.User;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.util.List;

@Service
public class ProjectService {

    private final ProjectRepository projectRepository;
    private final ObjectMapper json;

    public ProjectService(ProjectRepository projectRepository, ObjectMapper json) {
        this.projectRepository = projectRepository;
        this.json = json;
    }

    @Transactional(readOnly = true)
    public List<ProjectSummaryResponse> getProjectsForUser(User currentUser) {
        return projectRepository.findByUserIdOrderByCreatedAtDesc(currentUser.getId()).stream()
                .map(this::toSummary)
                .toList();
    }

    @Transactional
    public ProjectSummaryResponse createProject(CreateProjectRequest request, User currentUser) {
        Project project = new Project();
        project.setName(request.name());
        project.setUser(currentUser);

        Site site = new Site();
        site.setWidth(request.siteWidth());
        site.setLength(request.siteLength());
        site.setProject(project);
        project.setSite(site);

        return toSummary(projectRepository.save(project));
    }

    @Transactional(readOnly = true)
    public ProjectDetailResponse getProjectDetail(Long projectId, User currentUser) {
        Project project = findProjectOwnedByUser(projectId, currentUser);
        Site site = siteOf(project);

        return new ProjectDetailResponse(
                project.getId(), project.getName(), site.getWidth(), site.getLength(), lastChange(project),
                project.getBuildings().stream().map(b -> BuildingResponse.of(b, json)).toList(),
                project.getElements().stream().map(ElementResponse::of).toList());
    }

    @Transactional
    public void deleteProject(Long projectId, User currentUser) {
        projectRepository.delete(findProjectOwnedByUser(projectId, currentUser));
    }

    public Project findProjectOwnedByUser(Long projectId, User currentUser) {
        Project project = projectRepository.findById(projectId)
                .orElseThrow(() -> new ResourceNotFoundException("Project not found"));

        if (!project.getUser().getId().equals(currentUser.getId())) {
            throw new ResourceNotFoundException("Project not found"); // 404, not 403: do not reveal that the id exists
        }

        return project;
    }

    private ProjectSummaryResponse toSummary(Project project) {
        List<Building> buildings = project.getBuildings();
        int floorCount = buildings.stream().mapToInt(Building::getNumberOfFloors).sum();
        Site site = siteOf(project);

        return new ProjectSummaryResponse(project.getId(), project.getName(), lastChange(project),
                toInstant(project.getCreatedAt()), buildings.size(), floorCount, site.getWidth(), site.getLength());
    }

    // Old rows can have updated_at = NULL: fall back to created_at, and to null (never 1970) if both are missing
    private Instant lastChange(Project project) {
        Instant updated = toInstant(project.getUpdatedAt());
        return updated != null ? updated : toInstant(project.getCreatedAt());
    }

    // LocalDateTime has no zone: send an unambiguous UTC instant so every browser shows the right local time
    private static Instant toInstant(LocalDateTime value) {
        if (value == null) {
            return null;
        }
        Instant instant = value.atZone(ZoneId.systemDefault()).toInstant();
        return instant.toEpochMilli() <= 0 ? null : instant;
    }

    // Projects created before sites existed fall back to a default site
    private Site siteOf(Project project) {
        return project.getSite() != null ? project.getSite() : new Site();
    }
}
