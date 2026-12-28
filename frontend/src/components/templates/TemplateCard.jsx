import TemplateThumb from "./TemplateThumb.jsx";
import { Card } from "../../ui";

const round = (n) => Math.round(n * 10) / 10;

export default function TemplateCard({ template, onOpen }) {
  return (
    <Card
      interactive
      className="template-card"
      role="button"
      tabIndex={0}
      aria-label={`${template.name}, ${template.bedrooms} bedrooms. Open details`}
      onClick={() => onOpen(template)}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onOpen(template);
        }
      }}
    >
      <TemplateThumb template={template} />
      <div className="template-card__body">
        <div className="template-card__name" title={template.name}>
          {template.name}
          {template.archived && <span className="badge" style={{ marginLeft: 6 }}>Archived</span>}
        </div>
        <div className="template-card__meta">
          {template.bedrooms} bed · {template.bathrooms} bath · {round(template.area)} m²
        </div>
        <div className="template-card__meta">
          {round(template.width)} × {round(template.length)} m
        </div>
      </div>
    </Card>
  );
}
