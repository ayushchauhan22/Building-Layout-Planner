package com.college.building.building;

import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;

public interface TemplateDistributionRepository extends JpaRepository<TemplateDistribution, Long> {

    boolean existsByTemplateId(Long templateId);

    long countByTemplateId(Long templateId);

    // how many buildings use each template (one query for a whole page of templates)
    @org.springframework.data.jpa.repository.Query("select d.template.id, count(d) from TemplateDistribution d where d.template.id in :ids group by d.template.id")
    List<Object[]> countByTemplateIds(java.util.Collection<Long> ids);

    // the buildings (and their projects) that use one template, for the "why can't I delete this" explanation
    @org.springframework.data.jpa.repository.Query("""
            select d.building.project.id, d.building.project.name, d.building.name
            from TemplateDistribution d
            where d.template.id = :templateId
            order by d.building.project.name, d.building.name
            """)
    List<Object[]> usageOf(Long templateId);

    List<TemplateDistribution> findBySnapshotJsonIsNull();
}
