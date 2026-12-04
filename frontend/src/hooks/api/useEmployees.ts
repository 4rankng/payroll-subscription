/**
 * Compatibility barrel for the split employee domain hooks. The historical
 * import path keeps working; new code should import from the domain files:
 * - ./employees/crud — directory queries + employee CRUD/import/export
 * - ./employees/project-claims — partner self-service claims (PAYSUB-90)
 * - ./employees/access-grants — per-employee user access grants
 */
export * from "./employees/crud";
export * from "./employees/project-claims";
export * from "./employees/access-grants";
