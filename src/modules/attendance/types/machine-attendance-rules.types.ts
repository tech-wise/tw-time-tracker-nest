export type MachineAttendanceRulesView = {
  lateAfter: string;
  halfDayMinHours: number;
  fullDayMinHours: number;
  lateArrivalAfter: string;
  editDeadlineDay: number;
  updatedAt: string;
};

export type UpdateMachineAttendanceRulesCommand = Partial<
  Pick<MachineAttendanceRulesView, "lateAfter" | "halfDayMinHours" | "fullDayMinHours" | "lateArrivalAfter" | "editDeadlineDay">
>;