export type MachineAttendanceRulesView = {
  lateAfter: string;
  halfDayMinHours: number;
  fullDayMinHours: number;
  lateArrivalAfter: string;
  lateDepartureAfter: string;
  overtimeAfterHours: number;
  editDeadlineDay: number;
  updatedAt: string;
};

export type UpdateMachineAttendanceRulesCommand = Partial<
  Pick<
    MachineAttendanceRulesView,
    | "lateAfter"
    | "halfDayMinHours"
    | "fullDayMinHours"
    | "lateArrivalAfter"
    | "lateDepartureAfter"
    | "overtimeAfterHours"
    | "editDeadlineDay"
  >
>;