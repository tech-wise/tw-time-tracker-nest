export type CompanyHolidayView = {
  id: string;
  date: string;
  name: string;
  createdAt: string;
  updatedAt: string;
};

export type UpsertHolidayCommand = {
  date: string;
  name: string;
};
