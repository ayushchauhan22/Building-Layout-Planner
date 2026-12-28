package com.college.building.template;

import com.college.building.auth.CurrentUser;
import jakarta.validation.Valid;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.Arrays;
import java.util.List;

@RestController
@RequestMapping("/api/templates")
public class TemplateController {

    private final TemplateService service;
    private final CurrentUser currentUser;

    public TemplateController(TemplateService service, CurrentUser currentUser) {
        this.service = service;
        this.currentUser = currentUser;
    }

    // Paged + searched + filtered on the server, so the library stays fast with thousands of templates
    @GetMapping
    public PageResponse<TemplateResponse> search(
            @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "24") int size,
            @RequestParam(defaultValue = "") String q,
            @RequestParam(defaultValue = "All") String category,
            @RequestParam(defaultValue = "name") String sort,
            @RequestParam(defaultValue = "false") boolean archived) {
        return service.search(currentUser.get(), page, size, q, category, sort, archived);
    }

    @GetMapping("/defaults")
    public List<TemplateResponse> defaults() {
        return service.defaults(currentUser.get());
    }

    @GetMapping("/categories")
    public List<String> categories() {
        return service.categories(currentUser.get());
    }

    // The planner loads exactly the templates its buildings use
    @GetMapping("/by-ids")
    public List<TemplateResponse> byIds(@RequestParam String ids) {
        List<Long> parsed = Arrays.stream(ids.split(","))
                .map(String::trim)
                .filter(s -> !s.isEmpty())
                .limit(200)
                .map(Long::valueOf)
                .toList();
        return service.byIds(currentUser.get(), parsed);
    }

    @GetMapping("/{id}")
    public TemplateResponse getOne(@PathVariable Long id) {
        return service.get(currentUser.get(), id);
    }

    @PostMapping
    public TemplateResponse create(@Valid @RequestBody TemplateRequest request) {
        return service.create(currentUser.get(), request);
    }

    @PutMapping("/{id}")
    public TemplateResponse update(@PathVariable Long id, @Valid @RequestBody TemplateRequest request) {
        return service.update(currentUser.get(), id, request);
    }

    @GetMapping("/{id}/usage")
    public TemplateUsage usage(@PathVariable Long id) {
        return service.usage(currentUser.get(), id);
    }

    @PostMapping("/{id}/archive")
    public TemplateResponse archive(@PathVariable Long id) {
        return service.archive(currentUser.get(), id);
    }

    @PostMapping("/{id}/restore")
    public TemplateResponse restore(@PathVariable Long id) {
        return service.restore(currentUser.get(), id);
    }

    @DeleteMapping("/{id}")
    public ResponseEntity<Void> delete(@PathVariable Long id) {
        service.delete(currentUser.get(), id);
        return ResponseEntity.noContent().build();
    }
}
