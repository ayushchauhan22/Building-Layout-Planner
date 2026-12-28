import { useCallback, useEffect, useRef, useState } from "react";
import * as templateService from "../services/templateService";
import { errorMessage } from "../services/api";
import useDebounced from "./useDebounced";

/**
 * Server-side search / filter / sort / paging of the template library.
 * `accumulate` = true appends pages ("load more", used in the planner picker); false shows one page at a time.
 */
export default function useTemplateSearch({ size = 24, accumulate = false, onLoaded } = {}) {
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("All");
  const [sort, setSort] = useState("name");
  const [archived, setArchived] = useState(false);
  const [page, setPage] = useState(0);
  const [items, setItems] = useState([]);
  const [meta, setMeta] = useState({ totalElements: 0, totalPages: 0 });
  const [status, setStatus] = useState("loading"); // loading | ready | error
  const [error, setError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);
  const [categories, setCategories] = useState([]);
  const onLoadedRef = useRef(onLoaded);
  onLoadedRef.current = onLoaded;

  const q = useDebounced(query, 300);

  // a new search always starts at the first page
  useEffect(() => setPage(0), [q, category, sort, archived, reloadKey]);

  useEffect(() => {
    templateService.getCategories().then(setCategories).catch(() => setCategories([]));
  }, [reloadKey]);

  useEffect(() => {
    const controller = new AbortController();
    setStatus("loading");
    templateService
      .searchTemplates({ page, size, q, category, sort, archived }, controller.signal)
      .then((result) => {
        setItems((previous) => (accumulate && page > 0 ? [...previous, ...result.content] : result.content));
        setMeta({ totalElements: result.totalElements, totalPages: result.totalPages });
        setStatus("ready");
        onLoadedRef.current?.(result.content);
      })
      .catch((err) => {
        if (controller.signal.aborted || err.code === "ERR_CANCELED") return;
        setError(errorMessage(err, "Could not load templates"));
        setStatus("error");
      });
    return () => controller.abort();
  }, [page, size, q, category, sort, archived, accumulate, reloadKey]);

  const reload = useCallback(() => setReloadKey((k) => k + 1), []);

  return {
    query, setQuery, category, setCategory, sort, setSort, archived, setArchived,
    page, setPage, items, categories, status, error, reload,
    totalElements: meta.totalElements,
    totalPages: meta.totalPages,
    hasMore: page + 1 < meta.totalPages,
    loadMore: () => setPage((p) => p + 1),
  };
}
