// Purpose: List the database operations department services may call.
// Boundary: No SQL. PrismaDepartmentsRepository is the only implementation. Input shapes live in types/.
import { CreateDepartmentCommand, DepartmentView, UpdateDepartmentCommand } from "../types";

export abstract class DepartmentsRepository {
  abstract list(): Promise<DepartmentView[]>;
  abstract findById(id: string): Promise<DepartmentView | null>;
  abstract create(input: CreateDepartmentCommand): Promise<DepartmentView>;
  abstract update(id: string, input: UpdateDepartmentCommand): Promise<DepartmentView>;
  abstract remove(id: string): Promise<void>;
  abstract countEmployees(id: string): Promise<number>;
}
