import { validateSpecificationValue } from "../validators/equipment-specifications.js";
import { CatalogueError, isDuplicateEntryError } from "./catalogue-errors.js";

const maxDisplayOrder = 4294967295;

function conflict(code, message) {
  throw new CatalogueError(code, message);
}

function compareRows(left, right) {
  const leftTemplate = left.template_id !== null;
  const rightTemplate = right.template_id !== null;
  if (leftTemplate !== rightTemplate) {
    return leftTemplate ? -1 : 1;
  }
  if (leftTemplate) {
    return (
      left.template_display_order - right.template_display_order ||
      left.template_id - right.template_id
    );
  }
  return left.display_order - right.display_order || left.id - right.id;
}

function decorate(rows, templates) {
  const templatesById = new Map(
    templates.map((template) => [Number(template.id), template]),
  );
  const decorated = rows.map((row) => {
    const templateId =
      row.template_id === null || row.template_id === undefined
        ? null
        : Number(row.template_id);
    const template = templateId !== null ? templatesById.get(templateId) : null;
    return Object.freeze({
      ...row,
      id: Number(row.id),
      equipment_id: Number(row.equipment_id),
      template_id: templateId,
      display_name: template ? template.name : row.custom_name,
      display_unit: template
        ? (template.unit ?? null)
        : (row.custom_unit ?? null),
      template_display_order: template
        ? Number(template.display_order)
        : Number(row.display_order),
      display_order: Number(row.display_order),
    });
  });
  decorated.sort(compareRows);
  return decorated;
}

export function createEquipmentSpecificationsService({
  equipmentRepository,
  categoriesRepository,
  templatesRepository,
  specificationsRepository,
  withTransaction,
}) {
  if (
    !equipmentRepository ||
    !categoriesRepository ||
    !templatesRepository ||
    !specificationsRepository ||
    typeof withTransaction !== "function"
  ) {
    throw new Error(
      "Equipment, category, template and specification repositories and a transaction helper are required.",
    );
  }

  async function resolveEquipment(equipmentId, connection = null) {
    const equipment = await equipmentRepository.findById(
      equipmentId,
      connection,
    );
    if (!equipment) {
      conflict("NOT_FOUND", "Equipment was not found.");
    }
    return equipment;
  }

  async function getByEquipment(id) {
    const equipment = await resolveEquipment(id);
    const categoryId = Number(equipment.category_id);
    const templates = await templatesRepository.findByCategory(categoryId);
    const rows = await specificationsRepository.findByEquipment(id);
    return decorate(rows, templates);
  }

  async function replace(id, input, { now = new Date() } = {}) {
    try {
      return await withTransaction(async (connection) => {
        const equipment = await equipmentRepository.findForUpdate(
          id,
          connection,
        );
        if (!equipment) {
          conflict("NOT_FOUND", "Equipment was not found.");
        }
        if (equipment.archived_at != null) {
          conflict("ARCHIVED_RECORD", "Archived equipment cannot be modified.");
        }
        const categoryId = Number(equipment.category_id);
        const category = await categoriesRepository.findForUpdate(
          categoryId,
          connection,
        );
        if (!category) {
          conflict("CATEGORY_NOT_FOUND", "Category was not found.");
        }
        if (category.archived_at != null) {
          conflict(
            "CATEGORY_ARCHIVED",
            "Archived categories cannot be referenced.",
          );
        }
        const templates = await templatesRepository.findForUpdateByCategory(
          categoryId,
          connection,
        );
        const existing =
          await specificationsRepository.findForUpdateByEquipment(
            id,
            connection,
          );
        const templatesById = new Map(
          templates.map((template) => [Number(template.id), template]),
        );
        const existingById = new Map(
          existing.map((row) => [Number(row.id), row]),
        );

        // Resolve and validate every submitted entry before any destructive write.
        const templateEntries = [];
        const submittedTemplateIds = new Set();
        const detachTargets = new Map();
        const customEntries = [];
        for (const entry of input.specifications) {
          if (entry.kind === "template") {
            const template = templatesById.get(entry.templateId);
            if (!template) {
              conflict(
                "SPECIFICATION_TEMPLATE_INVALID",
                "Template does not belong to this equipment's category.",
              );
            }
            submittedTemplateIds.add(entry.templateId);
            templateEntries.push({ entry, template });
          } else if (entry.kind === "detach") {
            const row = existingById.get(entry.specificationId);
            if (
              !row ||
              row.template_id === null ||
              row.template_id === undefined
            ) {
              conflict(
                "SPECIFICATION_DETACH_INVALID",
                "Detachment requires an existing template-backed specification of this equipment.",
              );
            }
            const templateId = Number(row.template_id);
            const template = templatesById.get(templateId);
            if (!template) {
              conflict(
                "SPECIFICATION_DETACH_INVALID",
                "Detachment template could not be resolved.",
              );
            }
            detachTargets.set(entry.specificationId, { row, template });
          } else {
            customEntries.push(entry);
          }
        }

        for (const { row } of detachTargets.values()) {
          if (submittedTemplateIds.has(Number(row.template_id))) {
            conflict(
              "SPECIFICATION_CONFLICT",
              "A template-backed specification cannot be both submitted and detached.",
            );
          }
        }

        for (const template of templates) {
          if (
            Number(template.required) === 1 &&
            !submittedTemplateIds.has(Number(template.id))
          ) {
            conflict(
              "REQUIRED_SPECIFICATION_MISSING",
              "All required specification templates must be provided.",
            );
          }
        }

        // Names of all resulting custom rows must be unique case-insensitively
        // and must not collide with active template names in this category.
        const submittedNames = new Map();
        for (const { template } of detachTargets.values()) {
          const key = String(template.name).toLowerCase();
          if (submittedNames.has(key)) {
            conflict(
              "SPECIFICATION_NAME_CONFLICT",
              "Custom specification names must be unique per equipment.",
            );
          }
          submittedNames.set(key, {
            name: template.name,
            sourceTemplateId: Number(template.id),
          });
        }
        for (const entry of customEntries) {
          const key = entry.name.toLowerCase();
          if (submittedNames.has(key)) {
            conflict(
              "SPECIFICATION_NAME_CONFLICT",
              "Custom specification names must be unique per equipment.",
            );
          }
          submittedNames.set(key, { name: entry.name, sourceTemplateId: null });
        }
        for (const { name, sourceTemplateId } of submittedNames.values()) {
          const sourceTemplate =
            sourceTemplateId !== null
              ? templatesById.get(sourceTemplateId)
              : null;
          if (
            sourceTemplate &&
            String(sourceTemplate.name).toLowerCase() === name.toLowerCase()
          ) {
            continue;
          }
          if (
            await templatesRepository.nameExists(categoryId, name, {
              connection,
            })
          ) {
            conflict(
              "SPECIFICATION_TEMPLATE_NAME_CONFLICT",
              "Custom specification name conflicts with an active template.",
            );
          }
        }

        const customByName = new Map();
        for (const row of existing) {
          if (row.template_id === null || row.template_id === undefined) {
            customByName.set(String(row.custom_name).toLowerCase(), row);
          }
        }
        const retainedIds = new Set();
        for (const { entry } of templateEntries) {
          const row = existing.find(
            (candidate) => Number(candidate.template_id) === entry.templateId,
          );
          if (row) {
            retainedIds.add(Number(row.id));
          }
        }
        for (const specificationId of detachTargets.keys()) {
          retainedIds.add(specificationId);
        }
        const customAssignments = customEntries.map((entry) => {
          const row = customByName.get(entry.name.toLowerCase()) ?? null;
          if (row) {
            retainedIds.add(Number(row.id));
          }
          return { entry, row };
        });

        // Assigned custom positions follow all template orders and preserved
        // detached orders, so no new position collides with an existing one.
        let customBase = -1;
        for (const template of templates) {
          customBase = Math.max(customBase, Number(template.display_order));
        }
        for (const { row } of detachTargets.values()) {
          customBase = Math.max(customBase, Number(row.display_order));
        }
        customBase += 1;
        if (
          customAssignments.length > 0 &&
          customBase + customAssignments.length - 1 > maxDisplayOrder
        ) {
          conflict(
            "ORDER_CONFLICT",
            "Specification display order is exhausted.",
          );
        }

        async function assertNameAvailable(name, exceptId) {
          if (
            await specificationsRepository.customNameExists(
              { equipmentId: id, name, exceptId },
              connection,
            )
          ) {
            conflict(
              "SPECIFICATION_NAME_CONFLICT",
              "Custom specification name is already in use for this equipment.",
            );
          }
        }

        // Delete omitted rows (never silently detach them).
        for (const row of existing) {
          const rowId = Number(row.id);
          if (!retainedIds.has(rowId)) {
            const deleted = await specificationsRepository.remove(
              { id: rowId, equipmentId: id },
              connection,
            );
            if (!deleted) {
              conflict(
                "SPECIFICATION_CONFLICT",
                "Specification deletion conflict occurred.",
              );
            }
          }
        }

        for (const { entry, template } of templateEntries) {
          const canonical = validateSpecificationValue(
            template.value_type,
            entry.value,
          );
          const row = existing.find(
            (candidate) => Number(candidate.template_id) === entry.templateId,
          );
          const displayOrder = Number(template.display_order);
          if (row) {
            const updated = await specificationsRepository.update(
              {
                id: Number(row.id),
                equipmentId: id,
                valueType: template.value_type,
                value: canonical,
                displayOrder,
                now,
              },
              connection,
            );
            if (!updated) {
              conflict(
                "SPECIFICATION_CONFLICT",
                "Specification update conflict occurred.",
              );
            }
          } else {
            await specificationsRepository.insert(
              {
                equipmentId: id,
                templateId: entry.templateId,
                valueType: template.value_type,
                value: canonical,
                displayOrder,
                now,
              },
              connection,
            );
          }
        }

        for (const [
          specificationId,
          { row, template },
        ] of detachTargets.entries()) {
          await assertNameAvailable(template.name, specificationId);
          const detached = await specificationsRepository.detach(
            {
              id: specificationId,
              equipmentId: id,
              templateId: Number(row.template_id),
              name: template.name,
              unit: template.unit ?? null,
              now,
            },
            connection,
          );
          if (!detached) {
            conflict(
              "SPECIFICATION_CONFLICT",
              "Specification detachment conflict occurred.",
            );
          }
        }

        for (let index = 0; index < customAssignments.length; index += 1) {
          const { entry, row } = customAssignments[index];
          const displayOrder = customBase + index;
          await assertNameAvailable(entry.name, row ? Number(row.id) : null);
          if (row) {
            const updated = await specificationsRepository.update(
              {
                id: Number(row.id),
                equipmentId: id,
                valueType: entry.valueType,
                value: entry.value,
                customName: entry.name,
                customUnit: entry.unit,
                displayOrder,
                now,
              },
              connection,
            );
            if (!updated) {
              conflict(
                "SPECIFICATION_CONFLICT",
                "Specification update conflict occurred.",
              );
            }
          } else {
            await specificationsRepository.insert(
              {
                equipmentId: id,
                templateId: null,
                valueType: entry.valueType,
                value: entry.value,
                customName: entry.name,
                customUnit: entry.unit,
                displayOrder,
                now,
              },
              connection,
            );
          }
        }

        const finalRows = await specificationsRepository.findByEquipment(
          id,
          connection,
        );
        return decorate(finalRows, templates);
      });
    } catch (error) {
      if (isDuplicateEntryError(error)) {
        conflict("SPECIFICATION_CONFLICT", "Specification conflict occurred.");
      }
      throw error;
    }
  }

  return Object.freeze({
    getByEquipment,
    replace,
  });
}
