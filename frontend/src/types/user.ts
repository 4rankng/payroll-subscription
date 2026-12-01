export interface User {
  id: number;
  email: string;
  username: string;
  fullname: string;
  mobile?: string;
  /** Citizen ID (CCCD), shown on the users console. */
  cccd?: string;
  role: 'admin' | 'quanly' | 'ketoan' | 'nhanvien' | 'giamdoc';
  /** Account switch (PRD §5.3 disable): false = cannot log in until re-enabled. */
  is_active?: boolean;
  last_login?: string;
  created_at: string;
  updated_at: string;
  /** Current project assignment names (active window), batched with the list. */
  current_project_names?: string[];
}

export type UserFormData = {
  email: string;
  username: string;
  fullname: string;
  mobile?: string;
  password: string;
  role: User["role"] | "";
};

export interface CreateUserData {
  email?: string;
  username: string;
  fullname: string;
  password: string;
  role: 'admin' | 'quanly' | 'ketoan' | 'nhanvien' | 'giamdoc';
  mobile?: string;
}

export interface UpdateUserData {
  email?: string;
  username?: string;
  fullname?: string;
  role?: 'admin' | 'quanly' | 'ketoan' | 'nhanvien' | 'giamdoc';
  mobile?: string;
  /** Account switch: false disables the account (PRD §5.3), true re-enables. */
  is_active?: boolean;
}

export interface UserSummary {
  total_users: number;
  total_admins: number;
  total_partners: number;
  total_ketoans: number;
  total_giamdocs: number;
  total_employees: number;
  recent_logins_today: number;
}

export interface ResetPasswordData {
  password: string;
}

export interface UserActivitySummary {
  user_id: number;
  period_days: number;
  authentication: {
    total_logins: number;
    last_login: string | null;
  };
  payroll_operations: {
    timesheets_managed: number;
  };
  recent_activities: UserActivity[];
}

export interface UserActivity {
  id: number;
  action: string;
  entity_type: string;
  entity_id: number;
  business_context: string;
  impact_level: 'low' | 'medium' | 'high';
  ip_address: string;
  created_at: string;
}
