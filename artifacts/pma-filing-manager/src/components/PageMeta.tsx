import { useEffect } from "react";
import { NETWORK_CONFIG } from "@shared/networkConfig";

interface PageMetaProps {
  title: string;
  description?: string;
}

function getOrCreateMeta(selector: string, createAttr: string, createValue: string): Element {
  let el = document.querySelector(selector);
  if (!el) {
    el = document.createElement("meta");
    el.setAttribute(createAttr, createValue);
    document.head.appendChild(el);
  }
  return el;
}

export function PageMeta({ title, description }: PageMetaProps) {
  useEffect(() => {
    const prev = document.title;
    const fullTitle = `${title} | ${NETWORK_CONFIG.branding.fullTitle}`;
    document.title = fullTitle;

    const ogTitle = getOrCreateMeta('meta[property="og:title"]', "property", "og:title");
    const prevOgTitle = ogTitle.getAttribute("content") || "";
    ogTitle.setAttribute("content", fullTitle);

    let prevDesc = "";
    let prevOgDesc = "";

    if (description) {
      const meta = getOrCreateMeta('meta[name="description"]', "name", "description");
      prevDesc = meta.getAttribute("content") || "";
      meta.setAttribute("content", description);

      const ogDesc = getOrCreateMeta('meta[property="og:description"]', "property", "og:description");
      prevOgDesc = ogDesc.getAttribute("content") || "";
      ogDesc.setAttribute("content", description);
    }

    return () => {
      document.title = prev;
      ogTitle.setAttribute("content", prevOgTitle);
      if (description) {
        const meta = document.querySelector('meta[name="description"]');
        if (meta) meta.setAttribute("content", prevDesc);
        const ogDesc = document.querySelector('meta[property="og:description"]');
        if (ogDesc) ogDesc.setAttribute("content", prevOgDesc);
      }
    };
  }, [title, description]);

  return null;
}
