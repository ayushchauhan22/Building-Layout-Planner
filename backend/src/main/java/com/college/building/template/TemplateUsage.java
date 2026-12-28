package com.college.building.template;

import java.util.List;

/** Where a template is used: shown to the user when deleting it is refused. */
public record TemplateUsage(int count, List<ProjectUsage> projects) {

    public record ProjectUsage(Long projectId, String projectName, List<String> buildings) {
    }

    /** "1 building (Project A: Building 1)" / "3 buildings (2 projects: Project A, Project B)". */
    String describe() {
        if (count == 0) {
            return "no building";
        }
        String where = projects.size() == 1
                ? projects.get(0).projectName() + ": " + String.join(", ", projects.get(0).buildings())
                : projects.size() + " projects: " + String.join(", ", projects.stream().map(ProjectUsage::projectName).toList());
        return count + (count == 1 ? " building" : " buildings") + " (" + where + ")";
    }
}
