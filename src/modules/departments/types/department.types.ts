// Purpose: Declare the department view and the commands that create and change one.
// Boundary: No Prisma models and no HTTP types. Dates travel as ISO strings.
export type DepartmentView = {
  id: string;
  code: string;
  name: string;
  createdAt: string;
  updatedAt: string;
};

export type CreateDepartmentCommand = {
  code: string;
  name: string;
};

export type UpdateDepartmentCommand = Partial<CreateDepartmentCommand>;
