package com.college.building.template;

import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;

import java.util.Collection;
import java.util.List;

public interface TemplateRepository extends JpaRepository<Template, Long> {

    // A user sees the shared (owner is null) templates and their own. q is a lower-cased "%text%" pattern,
    // category "" means all categories (no null parameters: PostgreSQL cannot infer their type).
    @Query("""
            select t from Template t
            where (t.owner is null or t.owner.id = :userId)
              and (:category = '' or t.type = :category)
              and lower(t.name) like :q
              and ((:archivedOnly = true and t.archived = true) or (:archivedOnly = false and (t.archived is null or t.archived = false)))
            """)
    Page<Template> search(Long userId, String category, String q, boolean archivedOnly, Pageable pageable);

    @Query("""
            select t from Template t
            where t.id in :ids and (t.owner is null or t.owner.id = :userId)
            """)
    List<Template> findVisibleByIds(Collection<Long> ids, Long userId);

    @Query("""
            select distinct t.type from Template t
            where (t.owner is null or t.owner.id = :userId) and (t.archived is null or t.archived = false)
            order by t.type
            """)
    List<String> findCategories(Long userId);

    @Query("select count(t) > 0 from Template t where t.id = :id and (t.owner is null or t.owner.id = :userId)")
    boolean isVisible(Long id, Long userId);

    List<Template> findByFloorPlanImageStartingWith(String prefix);

    List<Template> findBySystemKeyIsNotNullOrderBySystemKey();

    java.util.Optional<Template> findBySystemKey(String systemKey);

    java.util.Optional<Template> findFirstByOwnerIsNullAndNameAndSystemKeyIsNull(String name);
}
