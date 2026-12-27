import { CatalogueError, isDuplicateEntryError } from "./catalogue-errors.js";

const periodOrder = Object.freeze({
  hourly: 0,
  daily: 1,
  weekly: 2,
  monthly: 3,
});

function conflict(code, message) {
  throw new CatalogueError(code, message);
}

export function createEquipmentPricingService({
  equipmentRepository,
  pricingRepository,
  withTransaction,
}) {
  if (
    !equipmentRepository ||
    !pricingRepository ||
    typeof withTransaction !== "function"
  ) {
    throw new Error(
      "Equipment and pricing repositories and a transaction helper are required.",
    );
  }

  async function getPricing(id) {
    const equipment = await equipmentRepository.findById(id);
    if (!equipment) {
      conflict("NOT_FOUND", "Equipment was not found.");
    }
    const rows = await pricingRepository.findByEquipment(id);
    return Object.freeze({
      pricingMode: equipment.pricing_mode,
      rates: rows,
    });
  }

  async function replaceRates(id, input, { now = new Date() } = {}) {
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

        const existing = await pricingRepository.findForUpdateByEquipment(
          id,
          connection,
        );
        const byPeriod = new Map(existing.map((row) => [row.period, row]));
        const supplied = new Map(
          input.rates.map((rate) => [rate.period, rate]),
        );

        const ordered = [...existing].sort(
          (a, b) => Number(a.id) - Number(b.id),
        );
        for (const row of ordered) {
          const rate = supplied.get(row.period);
          if (rate) {
            if (
              Number(row.active) !== 1 ||
              String(row.amount) !== rate.amount
            ) {
              const updated = await pricingRepository.activateOrUpdate(
                {
                  id: Number(row.id),
                  equipmentId: id,
                  amount: rate.amount,
                  active: 1,
                  now,
                },
                connection,
              );
              if (!updated) {
                conflict("PRICING_CONFLICT", "Pricing rate conflict occurred.");
              }
            }
          } else if (Number(row.active) === 1) {
            const deactivated = await pricingRepository.deactivate(
              { id: Number(row.id), equipmentId: id, now },
              connection,
            );
            if (!deactivated) {
              conflict("PRICING_CONFLICT", "Pricing rate conflict occurred.");
            }
          }
        }

        for (const rate of input.rates) {
          if (!byPeriod.has(rate.period)) {
            await pricingRepository.insert(
              {
                equipmentId: id,
                period: rate.period,
                amount: rate.amount,
                now,
              },
              connection,
            );
          }
        }

        if (equipment.pricing_mode !== "rates") {
          await equipmentRepository.update(
            { id, pricingMode: "rates", now },
            connection,
          );
        }

        const rows = await pricingRepository.findByEquipment(id, connection);
        rows.sort(
          (a, b) =>
            (periodOrder[a.period] ?? 99) - (periodOrder[b.period] ?? 99) ||
            Number(a.id) - Number(b.id),
        );
        return Object.freeze({ pricingMode: "rates", rates: rows });
      });
    } catch (error) {
      if (isDuplicateEntryError(error)) {
        conflict("PRICING_CONFLICT", "Pricing rate conflict occurred.");
      }
      throw error;
    }
  }

  return Object.freeze({ getPricing, replaceRates });
}
