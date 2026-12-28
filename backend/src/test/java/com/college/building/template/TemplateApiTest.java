package com.college.building.template;

import com.college.building.TestSupport;
import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders;

import java.util.ArrayList;
import java.util.Base64;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

class TemplateApiTest extends TestSupport {

    // 1x1 PNG
    static final byte[] PNG = Base64.getDecoder().decode(
            "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==");

    @Autowired
    TemplateRepository templates;

    // L-shaped unit (12 x 9 m, one corner cut out)
    static final String L_SHAPE = "{\"outline\":[[0,0],[12,0],[12,4],[6,4],[6,9],[0,9]],"
            + "\"walls\":[[0,4,6,4],[3,4,3,9],[6,4,6,9],[0,6,3,6]],\"rooms\":[{\"name\":\"Living\",\"type\":\"LIVING\",\"polygon\":[[0,0],[6,0],[6,4],[0,4]]}],"
            + "\"scaleMetersPerPixel\":0.02,\"imageWidthPx\":600,\"imageHeightPx\":450,"
            + "\"calibration\":{\"p1\":[0,0],\"p2\":[600,0],\"realLength\":12},\"extractionStatus\":\"AUTO_CONFIRMED\",\"confidence\":0.8}";

    private String body(String name, String category, String extra) {
        return "{\"name\":\"" + name + "\",\"type\":\"" + category + "\",\"description\":\"d\",\"bedrooms\":2,"
                + "\"bathrooms\":2,\"width\":9,\"length\":9,\"floorHeight\":3,\"color\":\"#8fa8e8\",\"maxFloors\":20" + extra + "}";
    }

    private JsonNode create(Browser browser, String body) throws Exception {
        MvcResult result = mvc.perform(browser.sign(post("/api/templates")).contentType(MediaType.APPLICATION_JSON).content(body)).andReturn();
        assertThat(result.getResponse().getStatus()).as(result.getResponse().getContentAsString()).isEqualTo(200);
        return json.readTree(result.getResponse().getContentAsString());
    }

    @Test
    void thousandsOfTemplatesArePagedSearchedAndFilteredOnTheServer() throws Exception {
        Browser browser = signup();
        List<Template> bulk = new ArrayList<>();
        for (int i = 0; i < 1500; i++) {
            Template t = new Template();
            t.setName("Bulk plan " + i);
            t.setType(i % 3 == 0 ? "2 BHK" : i % 3 == 1 ? "3 BHK" : "4 BHK");
            t.setWidth(9);
            t.setLength(9);
            t.setArea(81);
            bulk.add(t);
        }
        templates.saveAll(bulk);

        long start = System.currentTimeMillis();
        MvcResult page = mvc.perform(browser.get(get("/api/templates?page=2&size=24&category=3 BHK&q=bulk&sort=name")))
                .andExpect(status().isOk()).andReturn();
        long elapsed = System.currentTimeMillis() - start;
        JsonNode node = json.readTree(page.getResponse().getContentAsString());

        assertThat(node.get("content").size()).isEqualTo(24);
        assertThat(node.get("totalElements").asInt()).isEqualTo(500);
        assertThat(node.get("totalPages").asInt()).isEqualTo(21);
        assertThat(elapsed).as("one page of a 1500-row library").isLessThan(3000);
        for (JsonNode t : node.get("content")) {
            assertThat(t.get("type").asText()).isEqualTo("3 BHK");
        }

        // search is case-insensitive, page size is capped
        MvcResult search = mvc.perform(browser.get(get("/api/templates?q=BULK PLAN 1499&size=1000"))).andReturn();
        JsonNode found = json.readTree(search.getResponse().getContentAsString());
        assertThat(found.get("totalElements").asInt()).isEqualTo(1);
        MvcResult capped = mvc.perform(browser.get(get("/api/templates?size=100000"))).andReturn();
        assertThat(json.readTree(capped.getResponse().getContentAsString()).get("size").asInt()).isEqualTo(100);

        mvc.perform(browser.get(get("/api/templates/categories"))).andExpect(status().isOk())
                .andExpect(jsonPath("$[?(@=='2 BHK')]").exists());
        templates.deleteAll(bulk);
    }

    @Test
    void geometryRoundTripsAndDecidesTheSizeOfTheTemplate() throws Exception {
        Browser browser = signup();
        JsonNode created = create(browser, body("L unit", "3 BHK", ",\"geometry\":" + L_SHAPE));

        // area of the L = 12*4 + 6*5 = 78, bounding box 12 x 9 - computed by the server, not trusted from the client
        assertThat(created.get("area").asDouble()).isEqualTo(78.0);
        assertThat(created.get("width").asDouble()).isEqualTo(12.0);
        assertThat(created.get("length").asDouble()).isEqualTo(9.0);
        assertThat(created.get("editable").asBoolean()).isTrue();
        assertThat(created.get("geometry").get("outline").size()).isEqualTo(6);
        assertThat(created.get("geometry").get("walls").size()).isEqualTo(4);
        assertThat(created.get("geometry").get("extractionStatus").asText()).isEqualTo("AUTO_CONFIRMED");

        long id = created.get("id").asLong();
        JsonNode reopened = json.readTree(mvc.perform(browser.get(get("/api/templates/" + id))).andReturn().getResponse().getContentAsString());
        assertThat(reopened.get("geometry").get("outline")).isEqualTo(created.get("geometry").get("outline"));
        assertThat(reopened.get("geometry").get("scaleMetersPerPixel").asDouble()).isEqualTo(0.02);
        assertThat(reopened.get("geometry").get("version").asInt()).isEqualTo(1);

        // editing re-saves the geometry as a new version, without needing the image again
        mvc.perform(browser.sign(put("/api/templates/" + id)).contentType(MediaType.APPLICATION_JSON)
                        .content(body("L unit renamed", "3 BHK", ",\"geometry\":" + L_SHAPE)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.name").value("L unit renamed"))
                .andExpect(jsonPath("$.geometry.version").value(2));
    }

    @Test
    void outlinesThatCrossThemselvesOrAreTinyAreRejected() throws Exception {
        Browser browser = signup();
        String bowTie = "{\"outline\":[[0,0],[10,10],[10,0],[0,10]]}";
        mvc.perform(browser.sign(post("/api/templates")).contentType(MediaType.APPLICATION_JSON)
                        .content(body("bad", "2 BHK", ",\"geometry\":" + bowTie)))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.message").value("The outline crosses itself"));

        String tiny = "{\"outline\":[[0,0],[1,0],[1,1],[0,1]]}";
        mvc.perform(browser.sign(post("/api/templates")).contentType(MediaType.APPLICATION_JSON)
                        .content(body("tiny", "2 BHK", ",\"geometry\":" + tiny)))
                .andExpect(status().isBadRequest());

        String huge = "{\"outline\":[[0,0],[999,0],[999,999],[0,999]]}";
        mvc.perform(browser.sign(post("/api/templates")).contentType(MediaType.APPLICATION_JSON)
                        .content(body("huge", "2 BHK", ",\"geometry\":" + huge)))
                .andExpect(status().isBadRequest());
    }

    @Test
    void imageUploadAcceptsRealImagesOnlyAndServesThemBack() throws Exception {
        Browser browser = signup();
        MvcResult ok = mvc.perform(MockMvcRequestBuilders.multipart("/api/files/floor-plans")
                        .file(new MockMultipartFile("file", "plan.png", "image/png", PNG))
                        .cookie(new jakarta.servlet.http.Cookie("BP_SESSION", browser.cookie()))
                        .header("Origin", ORIGIN).header("X-CSRF-Token", browser.csrf()))
                .andExpect(status().isOk()).andExpect(jsonPath("$.contentType").value("image/png")).andReturn();
        String key = json.readTree(ok.getResponse().getContentAsString()).get("key").asText();

        MvcResult image = mvc.perform(get("/api/files/" + key)).andExpect(status().isOk()).andReturn();
        assertThat(image.getResponse().getContentAsByteArray()).isEqualTo(PNG);
        assertThat(image.getResponse().getHeader("X-Content-Type-Options")).isEqualTo("nosniff");

        // wrong type with a lying file name / content type
        mvc.perform(MockMvcRequestBuilders.multipart("/api/files/floor-plans")
                        .file(new MockMultipartFile("file", "plan.png", "image/png", "<html>not an image</html>".getBytes()))
                        .cookie(new jakarta.servlet.http.Cookie("BP_SESSION", browser.cookie()))
                        .header("Origin", ORIGIN).header("X-CSRF-Token", browser.csrf()))
                .andExpect(status().isBadRequest());

        // too large
        byte[] big = new byte[9 * 1024 * 1024];
        System.arraycopy(PNG, 0, big, 0, 8);
        mvc.perform(MockMvcRequestBuilders.multipart("/api/files/floor-plans")
                        .file(new MockMultipartFile("file", "big.png", "image/png", big))
                        .cookie(new jakarta.servlet.http.Cookie("BP_SESSION", browser.cookie()))
                        .header("Origin", ORIGIN).header("X-CSRF-Token", browser.csrf()))
                .andExpect(status().isBadRequest());

        // upload needs a login, and path tricks do not escape the storage directory
        mvc.perform(MockMvcRequestBuilders.multipart("/api/files/floor-plans")
                        .file(new MockMultipartFile("file", "plan.png", "image/png", PNG)).header("Origin", ORIGIN))
                .andExpect(status().isUnauthorized());
        mvc.perform(get("/api/files/..%2F..%2Fapplication.properties")).andExpect(status().is4xxClientError());
        mvc.perform(get("/api/files/not-a-key.png")).andExpect(status().isNotFound());

        // the key can be attached to a template; an unknown key cannot
        JsonNode t = create(browser, body("With image", "2 BHK", ",\"imageKey\":\"" + key + "\""));
        assertThat(t.get("imageKey").asText()).isEqualTo(key);
        mvc.perform(browser.sign(post("/api/templates")).contentType(MediaType.APPLICATION_JSON)
                        .content(body("Bad key", "2 BHK", ",\"imageKey\":\"00000000-0000-0000-0000-000000000000.png\"")))
                .andExpect(status().isBadRequest());
    }

    @Test
    void legacyDataUrlImagesAreMovedIntoFileStorage() throws Exception {
        Browser browser = signup();
        String dataUrl = "data:image/png;base64," + Base64.getEncoder().encodeToString(PNG);
        JsonNode t = create(browser, body("Legacy", "2 BHK", ",\"floorPlanImage\":\"" + dataUrl + "\""));
        assertThat(t.get("imageKey").asText()).endsWith(".png");
        assertThat(t.get("floorPlanImage").isNull()).isTrue();
    }

    @Test
    void templatesArePrivateToTheirOwnerAndSharedOnesAreReadOnly() throws Exception {
        Browser alice = signup();
        Browser bob = signup();
        long id = create(alice, body("Alice only", "2 BHK", "")).get("id").asLong();

        mvc.perform(bob.get(get("/api/templates/" + id))).andExpect(status().isNotFound());
        mvc.perform(bob.sign(put("/api/templates/" + id)).contentType(MediaType.APPLICATION_JSON)
                        .content(body("hijack", "2 BHK", ""))).andExpect(status().isNotFound());
        mvc.perform(bob.sign(delete("/api/templates/" + id))).andExpect(status().isNotFound());
        MvcResult bobList = mvc.perform(bob.get(get("/api/templates?q=alice+only"))).andReturn();
        assertThat(json.readTree(bobList.getResponse().getContentAsString()).get("totalElements").asInt()).isZero();
        MvcResult byIds = mvc.perform(bob.get(get("/api/templates/by-ids?ids=" + id))).andReturn();
        assertThat(json.readTree(byIds.getResponse().getContentAsString()).size()).isZero();

        // a seeded (shared) template can be read by anybody, but nobody can change it
        long shared = templates.findAll().stream().filter(t -> t.getOwner() == null).findFirst().orElseThrow().getId();
        mvc.perform(bob.get(get("/api/templates/" + shared))).andExpect(status().isOk())
                .andExpect(jsonPath("$.editable").value(false));
        mvc.perform(alice.sign(put("/api/templates/" + shared)).contentType(MediaType.APPLICATION_JSON)
                        .content(body("x", "2 BHK", ""))).andExpect(status().isForbidden());
        mvc.perform(alice.sign(delete("/api/templates/" + shared))).andExpect(status().isForbidden());

        // owner may delete an unused template
        mvc.perform(alice.sign(delete("/api/templates/" + id))).andExpect(status().isNoContent());
    }
}
