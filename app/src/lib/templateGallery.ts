/**
 * Template Gallery — 32 built-in spreadsheet templates across 8 categories.
 *
 * Each template has real sample data, formulas (SUM, AVERAGE, IF, etc.),
 * column widths, frozen rows, and styling metadata.
 */

import type { Cell, CellStyle, PivotTableConfig, Scenario, Sheet, SlicerConfig } from "../types";
import { cellKey } from "./cellUtils";
import { createSheet, generateSheetId } from "./fileTypes";

// ── Types ──────────────────────────────────────────────────────

export interface TemplateDefinition {
  id: string;
  name: string;
  category: TemplateCategory;
  description: string;
  thumbnail: string; // emoji icon
  cells: TemplateCellEntry[];
  styles: CellStyle[];
  columnWidths: Record<number, number>;
  frozenRows: number;
}

export interface TemplateCellEntry {
  row: number;
  col: number;
  value: string | number | boolean | null;
  formula?: string;
  styleIndex?: number;
}

export type TemplateCategory =
  | "Budget & Finance"
  | "Business"
  | "Project Management"
  | "Education"
  | "Personal"
  | "Data Analysis"
  | "Invoices"
  | "Calendars";

export const TEMPLATE_CATEGORIES: TemplateCategory[] = [
  "Budget & Finance",
  "Business",
  "Project Management",
  "Education",
  "Personal",
  "Data Analysis",
  "Invoices",
  "Calendars",
];

// ── Style Presets ──────────────────────────────────────────────

const S_HEADER: CellStyle = { bold: true, bgColor: "#1e293b", textColor: "#f8fafc", align: "center" };
const S_SECTION: CellStyle = { bold: true, bgColor: "#334155", textColor: "#e2e8f0" };
const S_BOLD: CellStyle = { bold: true };
const S_CURRENCY: CellStyle = { numberFormat: "$#,##0.00" };
const S_BOLD_CURRENCY: CellStyle = { bold: true, numberFormat: "$#,##0.00" };
const S_PERCENT: CellStyle = { numberFormat: "0%" };
const S_DATE: CellStyle = { numberFormat: "mm/dd/yyyy" };
const S_RIGHT: CellStyle = { align: "right" };
const S_BOLD_RIGHT: CellStyle = { bold: true, align: "right" };
const S_CENTER: CellStyle = { align: "center" };
const S_TOTAL_ROW: CellStyle = { bold: true, bgColor: "#1e3a5f", textColor: "#f0f9ff" };
const S_GREEN_BG: CellStyle = { bgColor: "#dcfce7" };
const S_RED_BG: CellStyle = { bgColor: "#fef2f2" };
const S_BLUE_BG: CellStyle = { bgColor: "#eff6ff" };

const SHARED_STYLES: CellStyle[] = [
  S_HEADER,       // 0
  S_SECTION,      // 1
  S_BOLD,         // 2
  S_CURRENCY,     // 3
  S_BOLD_CURRENCY,// 4
  S_PERCENT,      // 5
  S_DATE,         // 6
  S_RIGHT,        // 7
  S_BOLD_RIGHT,   // 8
  S_CENTER,       // 9
  S_TOTAL_ROW,    // 10
  S_GREEN_BG,     // 11
  S_RED_BG,       // 12
  S_BLUE_BG,      // 13
];

// Helpers
function h(row: number, col: number, value: string): TemplateCellEntry {
  return { row, col, value, styleIndex: 0 };
}
function c(row: number, col: number, value: string | number | boolean | null, styleIndex?: number): TemplateCellEntry {
  return { row, col, value, styleIndex };
}
function f(row: number, col: number, formula: string, styleIndex?: number): TemplateCellEntry {
  return { row, col, value: null, formula, styleIndex };
}

// ── Templates ──────────────────────────────────────────────────

// BUDGET & FINANCE

const MONTHLY_BUDGET: TemplateDefinition = {
  id: "monthly-budget",
  name: "Monthly Budget",
  category: "Budget & Finance",
  description: "Track monthly income vs. expenses with automatic balance.",
  thumbnail: "\uD83D\uDCB0",
  columnWidths: { 0: 180, 1: 120, 2: 120, 3: 120, 4: 150 },
  frozenRows: 1,
  styles: SHARED_STYLES,
  cells: [
    h(0, 0, "Category"), h(0, 1, "Budgeted"), h(0, 2, "Actual"), h(0, 3, "Difference"), h(0, 4, "Notes"),
    c(1, 0, "INCOME", 1), c(1, 1, null), c(1, 2, null),
    c(2, 0, "Salary"), c(2, 1, 5000, 3), c(2, 2, 5000, 3),
    c(3, 0, "Side Income"), c(3, 1, 500, 3), c(3, 2, 350, 3),
    c(4, 0, "Investments"), c(4, 1, 200, 3), c(4, 2, 180, 3),
    c(5, 0, "Total Income", 2), f(5, 1, "SUM(B3:B5)", 4), f(5, 2, "SUM(C3:C5)", 4), f(5, 3, "C6-B6", 4),
    c(7, 0, "EXPENSES", 1),
    c(8, 0, "Housing"), c(8, 1, 1500, 3), c(8, 2, 1500, 3),
    c(9, 0, "Transportation"), c(9, 1, 400, 3), c(9, 2, 380, 3),
    c(10, 0, "Food & Dining"), c(10, 1, 600, 3), c(10, 2, 720, 3),
    c(11, 0, "Utilities"), c(11, 1, 200, 3), c(11, 2, 185, 3),
    c(12, 0, "Insurance"), c(12, 1, 300, 3), c(12, 2, 300, 3),
    c(13, 0, "Entertainment"), c(13, 1, 150, 3), c(13, 2, 210, 3),
    c(14, 0, "Savings"), c(14, 1, 500, 3), c(14, 2, 400, 3),
    c(15, 0, "Total Expenses", 2), f(15, 1, "SUM(B9:B15)", 4), f(15, 2, "SUM(C9:C15)", 4), f(15, 3, "C16-B16", 4),
    c(17, 0, "NET BALANCE", 10), f(17, 1, "B6-B16", 4), f(17, 2, "C6-C16", 4), f(17, 3, "C18-B18", 4),
  ],
};

const ANNUAL_BUDGET: TemplateDefinition = {
  id: "annual-budget",
  name: "Annual Budget",
  category: "Budget & Finance",
  description: "12-month budget overview with quarterly and annual totals.",
  thumbnail: "\uD83D\uDCC5",
  columnWidths: { 0: 150, 1: 85, 2: 85, 3: 85, 4: 85, 5: 85, 6: 85, 7: 85, 8: 85, 9: 85, 10: 85, 11: 85, 12: 85, 13: 100 },
  frozenRows: 1,
  styles: SHARED_STYLES,
  cells: [
    h(0, 0, "Category"), h(0, 1, "Jan"), h(0, 2, "Feb"), h(0, 3, "Mar"), h(0, 4, "Apr"),
    h(0, 5, "May"), h(0, 6, "Jun"), h(0, 7, "Jul"), h(0, 8, "Aug"), h(0, 9, "Sep"),
    h(0, 10, "Oct"), h(0, 11, "Nov"), h(0, 12, "Dec"), h(0, 13, "Total"),
    c(1, 0, "Income", 2), c(1, 1, 5000), c(1, 2, 5000), c(1, 3, 5200), c(1, 4, 5000),
    c(1, 5, 5000), c(1, 6, 5500), c(1, 7, 5000), c(1, 8, 5000), c(1, 9, 5200),
    c(1, 10, 5000), c(1, 11, 5000), c(1, 12, 6000), f(1, 13, "SUM(B2:M2)", 4),
    c(2, 0, "Housing"), c(2, 1, 1500), c(2, 2, 1500), c(2, 3, 1500), c(2, 4, 1500),
    c(2, 5, 1500), c(2, 6, 1500), c(2, 7, 1500), c(2, 8, 1500), c(2, 9, 1500),
    c(2, 10, 1500), c(2, 11, 1500), c(2, 12, 1500), f(2, 13, "SUM(B3:M3)", 4),
    c(3, 0, "Food"), c(3, 1, 600), c(3, 2, 550), c(3, 3, 620), c(3, 4, 580),
    c(3, 5, 600), c(3, 6, 650), c(3, 7, 600), c(3, 8, 580), c(3, 9, 600),
    c(3, 10, 610), c(3, 11, 700), c(3, 12, 800), f(3, 13, "SUM(B4:M4)", 4),
    c(4, 0, "Transport"), c(4, 1, 300), c(4, 2, 300), c(4, 3, 300), c(4, 4, 300),
    c(4, 5, 300), c(4, 6, 300), c(4, 7, 300), c(4, 8, 300), c(4, 9, 300),
    c(4, 10, 300), c(4, 11, 300), c(4, 12, 300), f(4, 13, "SUM(B5:M5)", 4),
    c(5, 0, "Savings", 2), f(5, 1, "B2-B3-B4-B5"), f(5, 2, "C2-C3-C4-C5"), f(5, 3, "D2-D3-D4-D5"),
    f(5, 4, "E2-E3-E4-E5"), f(5, 5, "F2-F3-F4-F5"), f(5, 6, "G2-G3-G4-G5"),
    f(5, 7, "H2-H3-H4-H5"), f(5, 8, "I2-I3-I4-I5"), f(5, 9, "J2-J3-J4-J5"),
    f(5, 10, "K2-K3-K4-K5"), f(5, 11, "L2-L3-L4-L5"), f(5, 12, "M2-M3-M4-M5"), f(5, 13, "SUM(B6:M6)", 4),
  ],
};

const EXPENSE_TRACKER: TemplateDefinition = {
  id: "expense-tracker",
  name: "Expense Tracker",
  category: "Budget & Finance",
  description: "Log individual expenses with date, category, and running total.",
  thumbnail: "\uD83D\uDCDD",
  columnWidths: { 0: 100, 1: 200, 2: 120, 3: 100, 4: 120, 5: 120 },
  frozenRows: 1,
  styles: SHARED_STYLES,
  cells: [
    h(0, 0, "Date"), h(0, 1, "Description"), h(0, 2, "Category"), h(0, 3, "Amount"), h(0, 4, "Payment"), h(0, 5, "Running Total"),
    c(1, 0, "2026-03-01", 6), c(1, 1, "Grocery Store"), c(1, 2, "Food"), c(1, 3, 85.50, 3), c(1, 4, "Debit"), f(1, 5, "D2", 3),
    c(2, 0, "2026-03-02", 6), c(2, 1, "Gas Station"), c(2, 2, "Transport"), c(2, 3, 45.00, 3), c(2, 4, "Credit"), f(2, 5, "F2+D3", 3),
    c(3, 0, "2026-03-03", 6), c(3, 1, "Electric Bill"), c(3, 2, "Utilities"), c(3, 3, 120.00, 3), c(3, 4, "Auto-pay"), f(3, 5, "F3+D4", 3),
    c(4, 0, "2026-03-05", 6), c(4, 1, "Restaurant"), c(4, 2, "Dining"), c(4, 3, 62.30, 3), c(4, 4, "Credit"), f(4, 5, "F4+D5", 3),
    c(5, 0, "2026-03-07", 6), c(5, 1, "Streaming Service"), c(5, 2, "Entertainment"), c(5, 3, 15.99, 3), c(5, 4, "Credit"), f(5, 5, "F5+D6", 3),
    c(8, 0, "SUMMARY", 2),
    c(9, 0, "Total Spent", 2), f(9, 1, "SUM(D2:D100)", 4),
    c(10, 0, "Avg per Item", 2), f(10, 1, "AVERAGE(D2:D100)", 4),
    c(11, 0, "Count", 2), f(11, 1, "COUNT(D2:D100)"),
  ],
};

const SAVINGS_GOAL: TemplateDefinition = {
  id: "savings-goal",
  name: "Savings Goal",
  category: "Budget & Finance",
  description: "Track progress toward multiple savings goals with percentage complete.",
  thumbnail: "\uD83C\uDFAF",
  columnWidths: { 0: 180, 1: 120, 2: 120, 3: 100, 4: 140 },
  frozenRows: 1,
  styles: SHARED_STYLES,
  cells: [
    h(0, 0, "Goal"), h(0, 1, "Target"), h(0, 2, "Saved"), h(0, 3, "% Complete"), h(0, 4, "Remaining"),
    c(1, 0, "Emergency Fund"), c(1, 1, 10000, 3), c(1, 2, 6500, 3), f(1, 3, "C2/B2", 5), f(1, 4, "B2-C2", 3),
    c(2, 0, "Vacation"), c(2, 1, 3000, 3), c(2, 2, 1800, 3), f(2, 3, "C3/B3", 5), f(2, 4, "B3-C3", 3),
    c(3, 0, "New Laptop"), c(3, 1, 2000, 3), c(3, 2, 2000, 3), f(3, 3, "C4/B4", 5), f(3, 4, "B4-C4", 3),
    c(4, 0, "Car Down Payment"), c(4, 1, 5000, 3), c(4, 2, 1200, 3), f(4, 3, "C5/B5", 5), f(4, 4, "B5-C5", 3),
    c(6, 0, "Total", 10), f(6, 1, "SUM(B2:B5)", 4), f(6, 2, "SUM(C2:C5)", 4), f(6, 3, "C7/B7", 5), f(6, 4, "SUM(E2:E5)", 4),
  ],
};

// BUSINESS

const SALES_PIPELINE: TemplateDefinition = {
  id: "sales-pipeline",
  name: "Sales Pipeline",
  category: "Business",
  description: "Track deals through stages with expected revenue and probability.",
  thumbnail: "\uD83D\uDCC8",
  columnWidths: { 0: 160, 1: 120, 2: 100, 3: 110, 4: 80, 5: 120, 6: 100 },
  frozenRows: 1,
  styles: SHARED_STYLES,
  cells: [
    h(0, 0, "Deal Name"), h(0, 1, "Company"), h(0, 2, "Stage"), h(0, 3, "Value"), h(0, 4, "Prob %"), h(0, 5, "Expected"), h(0, 6, "Close Date"),
    c(1, 0, "Website Redesign"), c(1, 1, "Acme Corp"), c(1, 2, "Proposal"), c(1, 3, 25000, 3), c(1, 4, 60, 5), f(1, 5, "D2*E2", 3), c(1, 6, "2026-04-15"),
    c(2, 0, "Cloud Migration"), c(2, 1, "TechStart"), c(2, 2, "Negotiation"), c(2, 3, 50000, 3), c(2, 4, 80, 5), f(2, 5, "D3*E3", 3), c(2, 6, "2026-03-30"),
    c(3, 0, "Mobile App"), c(3, 1, "RetailCo"), c(3, 2, "Discovery"), c(3, 3, 35000, 3), c(3, 4, 30, 5), f(3, 5, "D4*E4", 3), c(3, 6, "2026-05-20"),
    c(4, 0, "API Integration"), c(4, 1, "DataFlow"), c(4, 2, "Closed Won"), c(4, 3, 15000, 3), c(4, 4, 100, 5), f(4, 5, "D5*E5", 3), c(4, 6, "2026-03-01"),
    c(5, 0, "Security Audit"), c(5, 1, "SafeBank"), c(5, 2, "Qualification"), c(5, 3, 20000, 3), c(5, 4, 40, 5), f(5, 5, "D6*E6", 3), c(5, 6, "2026-06-01"),
    c(7, 0, "Pipeline Total", 10), f(7, 3, "SUM(D2:D6)", 4), f(7, 5, "SUM(F2:F6)", 4),
  ],
};

const CRM_TRACKER: TemplateDefinition = {
  id: "crm-tracker",
  name: "CRM Tracker",
  category: "Business",
  description: "Simple customer relationship management with contacts and status.",
  thumbnail: "\uD83D\uDC65",
  columnWidths: { 0: 140, 1: 130, 2: 180, 3: 120, 4: 100, 5: 100, 6: 120 },
  frozenRows: 1,
  styles: SHARED_STYLES,
  cells: [
    h(0, 0, "Name"), h(0, 1, "Company"), h(0, 2, "Email"), h(0, 3, "Phone"), h(0, 4, "Status"), h(0, 5, "Priority"), h(0, 6, "Last Contact"),
    c(1, 0, "Alice Johnson"), c(1, 1, "Acme Corp"), c(1, 2, "alice@acme.com"), c(1, 3, "555-0101"), c(1, 4, "Active"), c(1, 5, "High"), c(1, 6, "2026-03-05"),
    c(2, 0, "Bob Smith"), c(2, 1, "TechStart"), c(2, 2, "bob@techstart.io"), c(2, 3, "555-0102"), c(2, 4, "Lead"), c(2, 5, "Medium"), c(2, 6, "2026-03-01"),
    c(3, 0, "Carol Davis"), c(3, 1, "RetailCo"), c(3, 2, "carol@retailco.com"), c(3, 3, "555-0103"), c(3, 4, "Prospect"), c(3, 5, "High"), c(3, 6, "2026-02-28"),
    c(4, 0, "David Lee"), c(4, 1, "DataFlow"), c(4, 2, "david@dataflow.ai"), c(4, 3, "555-0104"), c(4, 4, "Active"), c(4, 5, "Low"), c(4, 6, "2026-03-08"),
    c(5, 0, "Eve Wilson"), c(5, 1, "SafeBank"), c(5, 2, "eve@safebank.com"), c(5, 3, "555-0105"), c(5, 4, "Churned"), c(5, 5, "Medium"), c(5, 6, "2026-01-15"),
  ],
};

const MEETING_MINUTES: TemplateDefinition = {
  id: "meeting-minutes",
  name: "Meeting Minutes",
  category: "Business",
  description: "Record meeting details, attendees, action items, and deadlines.",
  thumbnail: "\uD83D\uDCCB",
  columnWidths: { 0: 60, 1: 200, 2: 120, 3: 100, 4: 100 },
  frozenRows: 1,
  styles: SHARED_STYLES,
  cells: [
    c(0, 0, "Meeting:", 2), c(0, 1, "Weekly Team Standup"),
    c(1, 0, "Date:", 2), c(1, 1, "2026-03-09"), c(1, 2, "Time:", 2), c(1, 3, "10:00 AM"),
    c(2, 0, "Location:", 2), c(2, 1, "Conference Room B / Zoom"),
    c(4, 0, "Attendees:", 2), c(4, 1, "Alice, Bob, Carol, David"),
    h(6, 0, "#"), h(6, 1, "Action Item"), h(6, 2, "Owner"), h(6, 3, "Due Date"), h(6, 4, "Status"),
    c(7, 0, 1, 9), c(7, 1, "Finalize Q2 roadmap"), c(7, 2, "Alice"), c(7, 3, "2026-03-15"), c(7, 4, "In Progress"),
    c(8, 0, 2, 9), c(8, 1, "Review vendor proposals"), c(8, 2, "Bob"), c(8, 3, "2026-03-12"), c(8, 4, "Not Started"),
    c(9, 0, 3, 9), c(9, 1, "Update documentation"), c(9, 2, "Carol"), c(9, 3, "2026-03-20"), c(9, 4, "Done"),
    c(10, 0, 4, 9), c(10, 1, "Schedule client demo"), c(10, 2, "David"), c(10, 3, "2026-03-18"), c(10, 4, "Not Started"),
  ],
};

const EMPLOYEE_DIRECTORY: TemplateDefinition = {
  id: "employee-directory",
  name: "Employee Directory",
  category: "Business",
  description: "Company employee list with departments, roles, and contact info.",
  thumbnail: "\uD83C\uDFE2",
  columnWidths: { 0: 50, 1: 140, 2: 120, 3: 140, 4: 180, 5: 120, 6: 100 },
  frozenRows: 1,
  styles: SHARED_STYLES,
  cells: [
    h(0, 0, "ID"), h(0, 1, "Name"), h(0, 2, "Department"), h(0, 3, "Title"), h(0, 4, "Email"), h(0, 5, "Phone"), h(0, 6, "Start Date"),
    c(1, 0, 1001), c(1, 1, "Alice Johnson"), c(1, 2, "Engineering"), c(1, 3, "Senior Engineer"), c(1, 4, "alice@company.com"), c(1, 5, "555-0101"), c(1, 6, "2022-01-15"),
    c(2, 0, 1002), c(2, 1, "Bob Smith"), c(2, 2, "Marketing"), c(2, 3, "Marketing Manager"), c(2, 4, "bob@company.com"), c(2, 5, "555-0102"), c(2, 6, "2021-06-01"),
    c(3, 0, 1003), c(3, 1, "Carol Davis"), c(3, 2, "Engineering"), c(3, 3, "Tech Lead"), c(3, 4, "carol@company.com"), c(3, 5, "555-0103"), c(3, 6, "2020-03-20"),
    c(4, 0, 1004), c(4, 1, "David Lee"), c(4, 2, "Sales"), c(4, 3, "Account Executive"), c(4, 4, "david@company.com"), c(4, 5, "555-0104"), c(4, 6, "2023-09-10"),
    c(5, 0, 1005), c(5, 1, "Eve Wilson"), c(5, 2, "HR"), c(5, 3, "HR Director"), c(5, 4, "eve@company.com"), c(5, 5, "555-0105"), c(5, 6, "2019-11-01"),
  ],
};

// PROJECT MANAGEMENT

const GANTT_CHART: TemplateDefinition = {
  id: "gantt-chart",
  name: "Gantt Chart",
  category: "Project Management",
  description: "Date-based project timeline with task dependencies and duration.",
  thumbnail: "\uD83D\uDCC5",
  columnWidths: { 0: 50, 1: 180, 2: 100, 3: 100, 4: 80, 5: 80, 6: 100 },
  frozenRows: 1,
  styles: SHARED_STYLES,
  cells: [
    h(0, 0, "ID"), h(0, 1, "Task"), h(0, 2, "Start"), h(0, 3, "End"), h(0, 4, "Days"), h(0, 5, "% Done"), h(0, 6, "Depends On"),
    c(1, 0, 1, 9), c(1, 1, "Requirements"), c(1, 2, "2026-03-10"), c(1, 3, "2026-03-14"), f(1, 4, "5"), c(1, 5, 100, 5), c(1, 6, ""),
    c(2, 0, 2, 9), c(2, 1, "UI Design"), c(2, 2, "2026-03-15"), c(2, 3, "2026-03-21"), f(2, 4, "7"), c(2, 5, 75, 5), c(2, 6, "Task 1"),
    c(3, 0, 3, 9), c(3, 1, "Backend Dev"), c(3, 2, "2026-03-17"), c(3, 3, "2026-03-28"), f(3, 4, "12"), c(3, 5, 50, 5), c(3, 6, "Task 1"),
    c(4, 0, 4, 9), c(4, 1, "Frontend Dev"), c(4, 2, "2026-03-22"), c(4, 3, "2026-04-04"), f(4, 4, "14"), c(4, 5, 20, 5), c(4, 6, "Task 2"),
    c(5, 0, 5, 9), c(5, 1, "Integration"), c(5, 2, "2026-04-05"), c(5, 3, "2026-04-11"), f(5, 4, "7"), c(5, 5, 0, 5), c(5, 6, "Tasks 3,4"),
    c(6, 0, 6, 9), c(6, 1, "Testing & QA"), c(6, 2, "2026-04-12"), c(6, 3, "2026-04-18"), f(6, 4, "7"), c(6, 5, 0, 5), c(6, 6, "Task 5"),
    c(7, 0, 7, 9), c(7, 1, "Deployment"), c(7, 2, "2026-04-19"), c(7, 3, "2026-04-21"), f(7, 4, "3"), c(7, 5, 0, 5), c(7, 6, "Task 6"),
    c(9, 0, "Average Progress", 2), f(9, 5, "AVERAGE(F2:F8)", 5),
  ],
};

const TASK_TRACKER: TemplateDefinition = {
  id: "task-tracker",
  name: "Task Tracker",
  category: "Project Management",
  description: "Track tasks with priority, status, assignee, and due dates.",
  thumbnail: "\u2705",
  columnWidths: { 0: 50, 1: 200, 2: 100, 3: 80, 4: 90, 5: 100, 6: 150 },
  frozenRows: 1,
  styles: SHARED_STYLES,
  cells: [
    h(0, 0, "ID"), h(0, 1, "Task"), h(0, 2, "Assignee"), h(0, 3, "Priority"), h(0, 4, "Status"), h(0, 5, "Due Date"), h(0, 6, "Notes"),
    c(1, 0, 1, 9), c(1, 1, "Set up project repo"), c(1, 2, "Alice"), c(1, 3, "High"), c(1, 4, "Done"), c(1, 5, "2026-03-10"),
    c(2, 0, 2, 9), c(2, 1, "Design database schema"), c(2, 2, "Bob"), c(2, 3, "High"), c(2, 4, "In Progress"), c(2, 5, "2026-03-12"),
    c(3, 0, 3, 9), c(3, 1, "Create API endpoints"), c(3, 2, "Carol"), c(3, 3, "Medium"), c(3, 4, "In Progress"), c(3, 5, "2026-03-15"),
    c(4, 0, 4, 9), c(4, 1, "Write unit tests"), c(4, 2, "David"), c(4, 3, "Medium"), c(4, 4, "To Do"), c(4, 5, "2026-03-18"),
    c(5, 0, 5, 9), c(5, 1, "Deploy to staging"), c(5, 2, "Alice"), c(5, 3, "Low"), c(5, 4, "To Do"), c(5, 5, "2026-03-20"),
    c(6, 0, 6, 9), c(6, 1, "User acceptance testing"), c(6, 2, "Eve"), c(6, 3, "High"), c(6, 4, "To Do"), c(6, 5, "2026-03-25"),
  ],
};

const SPRINT_BOARD: TemplateDefinition = {
  id: "sprint-board",
  name: "Sprint Board",
  category: "Project Management",
  description: "Agile sprint tracking with story points and velocity metrics.",
  thumbnail: "\uD83C\uDFC3",
  columnWidths: { 0: 60, 1: 200, 2: 80, 3: 80, 4: 90, 5: 100, 6: 80 },
  frozenRows: 1,
  styles: SHARED_STYLES,
  cells: [
    h(0, 0, "Ticket"), h(0, 1, "Story"), h(0, 2, "Points"), h(0, 3, "Status"), h(0, 4, "Assignee"), h(0, 5, "Sprint"), h(0, 6, "Type"),
    c(1, 0, "FS-101"), c(1, 1, "User login flow"), c(1, 2, 5), c(1, 3, "Done"), c(1, 4, "Alice"), c(1, 5, "Sprint 1"), c(1, 6, "Feature"),
    c(2, 0, "FS-102"), c(2, 1, "Password reset"), c(2, 2, 3), c(2, 3, "Done"), c(2, 4, "Bob"), c(2, 5, "Sprint 1"), c(2, 6, "Feature"),
    c(3, 0, "FS-103"), c(3, 1, "Fix header alignment"), c(3, 2, 1), c(3, 3, "In Progress"), c(3, 4, "Carol"), c(3, 5, "Sprint 1"), c(3, 6, "Bug"),
    c(4, 0, "FS-104"), c(4, 1, "Dashboard widgets"), c(4, 2, 8), c(4, 3, "In Progress"), c(4, 4, "David"), c(4, 5, "Sprint 1"), c(4, 6, "Feature"),
    c(5, 0, "FS-105"), c(5, 1, "API rate limiting"), c(5, 2, 5), c(5, 3, "To Do"), c(5, 4, "Eve"), c(5, 5, "Sprint 1"), c(5, 6, "Feature"),
    c(7, 0, "Sprint 1", 2), c(7, 1, "Velocity", 2), f(7, 2, "SUM(C2:C6)"), c(7, 3, "Committed", 2),
    c(8, 0, "", 2), c(8, 1, "Done Points", 2), f(8, 2, "8"),
  ],
};

const RISK_REGISTER: TemplateDefinition = {
  id: "risk-register",
  name: "Risk Register",
  category: "Project Management",
  description: "Identify and track project risks with impact, likelihood, and mitigation.",
  thumbnail: "\u26A0\uFE0F",
  columnWidths: { 0: 50, 1: 180, 2: 80, 3: 80, 4: 80, 5: 200, 6: 100 },
  frozenRows: 1,
  styles: SHARED_STYLES,
  cells: [
    h(0, 0, "ID"), h(0, 1, "Risk Description"), h(0, 2, "Impact"), h(0, 3, "Likelihood"), h(0, 4, "Score"), h(0, 5, "Mitigation"), h(0, 6, "Owner"),
    c(1, 0, "R1", 9), c(1, 1, "Key developer leaves"), c(1, 2, 5), c(1, 3, 3), f(1, 4, "C2*D2"), c(1, 5, "Cross-train team members"), c(1, 6, "PM"),
    c(2, 0, "R2", 9), c(2, 1, "Scope creep"), c(2, 2, 4), c(2, 3, 4), f(2, 4, "C3*D3"), c(2, 5, "Strict change control process"), c(2, 6, "PM"),
    c(3, 0, "R3", 9), c(3, 1, "API vendor outage"), c(3, 2, 3), c(3, 3, 2), f(3, 4, "C4*D4"), c(3, 5, "Multi-vendor fallback"), c(3, 6, "Tech Lead"),
    c(4, 0, "R4", 9), c(4, 1, "Budget overrun"), c(4, 2, 4), c(4, 3, 3), f(4, 4, "C5*D5"), c(4, 5, "Weekly budget reviews"), c(4, 6, "Finance"),
    c(6, 0, "Avg Score", 2), f(6, 4, "AVERAGE(E2:E5)"),
    c(7, 0, "Max Score", 2), f(7, 4, "MAX(E2:E5)"),
  ],
};

// EDUCATION

const GRADE_TRACKER: TemplateDefinition = {
  id: "grade-tracker",
  name: "Grade Tracker",
  category: "Education",
  description: "Track student grades with weighted averages and letter grades.",
  thumbnail: "\uD83D\uDCDA",
  columnWidths: { 0: 140, 1: 80, 2: 80, 3: 80, 4: 80, 5: 80, 6: 100, 7: 60 },
  frozenRows: 2,
  styles: SHARED_STYLES,
  cells: [
    c(0, 0, "Weight:", 2), c(0, 1, "20%", 9), c(0, 2, "20%", 9), c(0, 3, "25%", 9), c(0, 4, "25%", 9), c(0, 5, "10%", 9),
    h(1, 0, "Student"), h(1, 1, "HW"), h(1, 2, "Quiz"), h(1, 3, "Midterm"), h(1, 4, "Final"), h(1, 5, "Particip."), h(1, 6, "Weighted"), h(1, 7, "Grade"),
    c(2, 0, "Emma Thompson"), c(2, 1, 92), c(2, 2, 88), c(2, 3, 85), c(2, 4, 90), c(2, 5, 95), f(2, 6, "B3*0.2+C3*0.2+D3*0.25+E3*0.25+F3*0.1"),
    f(2, 7, 'IF(G3>=90,"A",IF(G3>=80,"B",IF(G3>=70,"C",IF(G3>=60,"D","F"))))'),
    c(3, 0, "Jamie Wilson"), c(3, 1, 78), c(3, 2, 82), c(3, 3, 75), c(3, 4, 80), c(3, 5, 85), f(3, 6, "B4*0.2+C4*0.2+D4*0.25+E4*0.25+F4*0.1"),
    f(3, 7, 'IF(G4>=90,"A",IF(G4>=80,"B",IF(G4>=70,"C",IF(G4>=60,"D","F"))))'),
    c(4, 0, "Sophia Martinez"), c(4, 1, 95), c(4, 2, 91), c(4, 3, 93), c(4, 4, 97), c(4, 5, 90), f(4, 6, "B5*0.2+C5*0.2+D5*0.25+E5*0.25+F5*0.1"),
    f(4, 7, 'IF(G5>=90,"A",IF(G5>=80,"B",IF(G5>=70,"C",IF(G5>=60,"D","F"))))'),
    c(5, 0, "Liam Brown"), c(5, 1, 65), c(5, 2, 70), c(5, 3, 68), c(5, 4, 72), c(5, 5, 75), f(5, 6, "B6*0.2+C6*0.2+D6*0.25+E6*0.25+F6*0.1"),
    f(5, 7, 'IF(G6>=90,"A",IF(G6>=80,"B",IF(G6>=70,"C",IF(G6>=60,"D","F"))))'),
    c(7, 0, "Class Average", 2), f(7, 6, "AVERAGE(G3:G6)"),
    c(8, 0, "Highest", 2), f(8, 6, "MAX(G3:G6)"),
    c(9, 0, "Lowest", 2), f(9, 6, "MIN(G3:G6)"),
  ],
};

const ATTENDANCE_SHEET: TemplateDefinition = {
  id: "attendance-sheet",
  name: "Attendance Sheet",
  category: "Education",
  description: "Track student attendance across dates with present/absent counts.",
  thumbnail: "\uD83D\uDCCB",
  columnWidths: { 0: 150, 1: 60, 2: 60, 3: 60, 4: 60, 5: 60, 6: 80, 7: 80 },
  frozenRows: 1,
  styles: SHARED_STYLES,
  cells: [
    h(0, 0, "Student"), h(0, 1, "Mon"), h(0, 2, "Tue"), h(0, 3, "Wed"), h(0, 4, "Thu"), h(0, 5, "Fri"), h(0, 6, "Present"), h(0, 7, "Absent"),
    c(1, 0, "Emma Thompson"), c(1, 1, "P", 9), c(1, 2, "P", 9), c(1, 3, "A", 9), c(1, 4, "P", 9), c(1, 5, "P", 9),
    f(1, 6, 'COUNTIF(B2:F2,"P")'), f(1, 7, 'COUNTIF(B2:F2,"A")'),
    c(2, 0, "Jamie Wilson"), c(2, 1, "P", 9), c(2, 2, "P", 9), c(2, 3, "P", 9), c(2, 4, "P", 9), c(2, 5, "P", 9),
    f(2, 6, 'COUNTIF(B3:F3,"P")'), f(2, 7, 'COUNTIF(B3:F3,"A")'),
    c(3, 0, "Sophia Martinez"), c(3, 1, "P", 9), c(3, 2, "A", 9), c(3, 3, "P", 9), c(3, 4, "A", 9), c(3, 5, "P", 9),
    f(3, 6, 'COUNTIF(B4:F4,"P")'), f(3, 7, 'COUNTIF(B4:F4,"A")'),
    c(4, 0, "Liam Brown"), c(4, 1, "A", 9), c(4, 2, "P", 9), c(4, 3, "P", 9), c(4, 4, "P", 9), c(4, 5, "A", 9),
    f(4, 6, 'COUNTIF(B5:F5,"P")'), f(4, 7, 'COUNTIF(B5:F5,"A")'),
  ],
};

const COURSE_PLANNER: TemplateDefinition = {
  id: "course-planner",
  name: "Course Planner",
  category: "Education",
  description: "Plan semester courses with credits, schedule, and GPA calculation.",
  thumbnail: "\uD83C\uDF93",
  columnWidths: { 0: 160, 1: 100, 2: 70, 3: 100, 4: 60, 5: 80, 6: 80 },
  frozenRows: 1,
  styles: SHARED_STYLES,
  cells: [
    h(0, 0, "Course"), h(0, 1, "Instructor"), h(0, 2, "Credits"), h(0, 3, "Schedule"), h(0, 4, "Grade"), h(0, 5, "GPA Pts"), h(0, 6, "Quality"),
    c(1, 0, "Calculus II"), c(1, 1, "Dr. Smith"), c(1, 2, 4), c(1, 3, "MWF 9:00"), c(1, 4, "A"), f(1, 5, 'IF(E2="A",4,IF(E2="B",3,IF(E2="C",2,IF(E2="D",1,0))))'), f(1, 6, "C2*F2"),
    c(2, 0, "Physics I"), c(2, 1, "Dr. Jones"), c(2, 2, 3), c(2, 3, "TTh 10:30"), c(2, 4, "B"), f(2, 5, 'IF(E3="A",4,IF(E3="B",3,IF(E3="C",2,IF(E3="D",1,0))))'), f(2, 6, "C3*F3"),
    c(3, 0, "English Comp"), c(3, 1, "Prof. Lee"), c(3, 2, 3), c(3, 3, "MWF 11:00"), c(3, 4, "A"), f(3, 5, 'IF(E4="A",4,IF(E4="B",3,IF(E4="C",2,IF(E4="D",1,0))))'), f(3, 6, "C4*F4"),
    c(4, 0, "History 101"), c(4, 1, "Prof. Davis"), c(4, 2, 3), c(4, 3, "TTh 2:00"), c(4, 4, "B"), f(4, 5, 'IF(E5="A",4,IF(E5="B",3,IF(E5="C",2,IF(E5="D",1,0))))'), f(4, 6, "C5*F5"),
    c(6, 0, "Total Credits", 2), f(6, 2, "SUM(C2:C5)"),
    c(7, 0, "GPA", 10), f(7, 2, "SUM(G2:G5)/SUM(C2:C5)"),
  ],
};

const STUDY_SCHEDULE: TemplateDefinition = {
  id: "study-schedule",
  name: "Study Schedule",
  category: "Education",
  description: "Weekly study planner with time blocks and subject allocation.",
  thumbnail: "\u23F0",
  columnWidths: { 0: 80, 1: 120, 2: 120, 3: 120, 4: 120, 5: 120, 6: 120, 7: 120 },
  frozenRows: 1,
  styles: SHARED_STYLES,
  cells: [
    h(0, 0, "Time"), h(0, 1, "Monday"), h(0, 2, "Tuesday"), h(0, 3, "Wednesday"), h(0, 4, "Thursday"), h(0, 5, "Friday"), h(0, 6, "Saturday"), h(0, 7, "Sunday"),
    c(1, 0, "8:00 AM", 2), c(1, 1, "Calculus"), c(1, 2, "Physics"), c(1, 3, "Calculus"), c(1, 4, "Physics"), c(1, 5, "Calculus"),
    c(2, 0, "10:00 AM", 2), c(2, 1, "English"), c(2, 2, "History"), c(2, 3, "English"), c(2, 4, "History"), c(2, 5, "Review"),
    c(3, 0, "12:00 PM", 2), c(3, 1, "Lunch", 9), c(3, 2, "Lunch", 9), c(3, 3, "Lunch", 9), c(3, 4, "Lunch", 9), c(3, 5, "Lunch", 9),
    c(4, 0, "1:00 PM", 2), c(4, 1, "Lab Work"), c(4, 2, "Problem Sets"), c(4, 3, "Lab Work"), c(4, 4, "Problem Sets"), c(4, 5, "Free"),
    c(5, 0, "3:00 PM", 2), c(5, 1, "Reading"), c(5, 2, "Group Study"), c(5, 3, "Reading"), c(5, 4, "Group Study"), c(5, 5, "Free"), c(5, 6, "Review All"), c(5, 7, "Rest"),
    c(6, 0, "5:00 PM", 2), c(6, 1, "Review"), c(6, 2, "Essays"), c(6, 3, "Review"), c(6, 4, "Essays"), c(6, 5, "Free"),
  ],
};

// PERSONAL

const MEAL_PLANNER: TemplateDefinition = {
  id: "meal-planner",
  name: "Meal Planner",
  category: "Personal",
  description: "Plan weekly meals with breakfast, lunch, dinner, and grocery list.",
  thumbnail: "\uD83C\uDF7D\uFE0F",
  columnWidths: { 0: 80, 1: 140, 2: 140, 3: 140, 4: 100 },
  frozenRows: 1,
  styles: SHARED_STYLES,
  cells: [
    h(0, 0, "Day"), h(0, 1, "Breakfast"), h(0, 2, "Lunch"), h(0, 3, "Dinner"), h(0, 4, "Calories"),
    c(1, 0, "Monday", 2), c(1, 1, "Oatmeal + Fruit"), c(1, 2, "Chicken Salad"), c(1, 3, "Grilled Salmon"), c(1, 4, 1800),
    c(2, 0, "Tuesday", 2), c(2, 1, "Eggs & Toast"), c(2, 2, "Turkey Wrap"), c(2, 3, "Pasta Primavera"), c(2, 4, 2000),
    c(3, 0, "Wednesday", 2), c(3, 1, "Smoothie Bowl"), c(3, 2, "Soup & Bread"), c(3, 3, "Stir Fry"), c(3, 4, 1750),
    c(4, 0, "Thursday", 2), c(4, 1, "Pancakes"), c(4, 2, "Grain Bowl"), c(4, 3, "Tacos"), c(4, 4, 2100),
    c(5, 0, "Friday", 2), c(5, 1, "Yogurt Parfait"), c(5, 2, "BLT Sandwich"), c(5, 3, "Pizza (homemade)"), c(5, 4, 2200),
    c(6, 0, "Saturday", 2), c(6, 1, "French Toast"), c(6, 2, "Leftovers"), c(6, 3, "BBQ Chicken"), c(6, 4, 2000),
    c(7, 0, "Sunday", 2), c(7, 1, "Brunch"), c(7, 2, "Light Snack"), c(7, 3, "Roast Dinner"), c(7, 4, 1900),
    c(9, 0, "Weekly Avg", 10), f(9, 4, "AVERAGE(E2:E8)"),
    c(10, 0, "Total", 2), f(10, 4, "SUM(E2:E8)"),
  ],
};

const WORKOUT_LOG: TemplateDefinition = {
  id: "workout-log",
  name: "Workout Log",
  category: "Personal",
  description: "Track exercises, sets, reps, and weight for strength training.",
  thumbnail: "\uD83D\uDCAA",
  columnWidths: { 0: 100, 1: 160, 2: 60, 3: 60, 4: 80, 5: 100, 6: 120 },
  frozenRows: 1,
  styles: SHARED_STYLES,
  cells: [
    h(0, 0, "Date"), h(0, 1, "Exercise"), h(0, 2, "Sets"), h(0, 3, "Reps"), h(0, 4, "Weight"), h(0, 5, "Volume"), h(0, 6, "Notes"),
    c(1, 0, "2026-03-09"), c(1, 1, "Bench Press"), c(1, 2, 4), c(1, 3, 8), c(1, 4, 185), f(1, 5, "C2*D2*E2"), c(1, 6, "Good form"),
    c(2, 0, "2026-03-09"), c(2, 1, "Squat"), c(2, 2, 4), c(2, 3, 6), c(2, 4, 225), f(2, 5, "C3*D3*E3"), c(2, 6, "PR!"),
    c(3, 0, "2026-03-09"), c(3, 1, "Deadlift"), c(3, 2, 3), c(3, 3, 5), c(3, 4, 275), f(3, 5, "C4*D4*E4"),
    c(4, 0, "2026-03-09"), c(4, 1, "Overhead Press"), c(4, 2, 3), c(4, 3, 10), c(4, 4, 95), f(4, 5, "C5*D5*E5"),
    c(5, 0, "2026-03-09"), c(5, 1, "Barbell Row"), c(5, 2, 4), c(5, 3, 8), c(5, 4, 155), f(5, 5, "C6*D6*E6"),
    c(7, 0, "Total Volume", 10), f(7, 5, "SUM(F2:F6)"),
    c(8, 0, "Avg Weight", 2), f(8, 4, "AVERAGE(E2:E6)"),
  ],
};

const TRAVEL_ITINERARY: TemplateDefinition = {
  id: "travel-itinerary",
  name: "Travel Itinerary",
  category: "Personal",
  description: "Plan trips with dates, activities, accommodation, and budget.",
  thumbnail: "\u2708\uFE0F",
  columnWidths: { 0: 100, 1: 80, 2: 180, 3: 140, 4: 100, 5: 120 },
  frozenRows: 1,
  styles: SHARED_STYLES,
  cells: [
    h(0, 0, "Date"), h(0, 1, "Day"), h(0, 2, "Activity"), h(0, 3, "Accommodation"), h(0, 4, "Cost"), h(0, 5, "Booked?"),
    c(1, 0, "2026-06-15"), c(1, 1, "Day 1"), c(1, 2, "Flight + Airport Transfer"), c(1, 3, "Hotel Miramar"), c(1, 4, 450, 3), c(1, 5, "Yes"),
    c(2, 0, "2026-06-16"), c(2, 1, "Day 2"), c(2, 2, "City Walking Tour"), c(2, 3, "Hotel Miramar"), c(2, 4, 150, 3), c(2, 5, "Yes"),
    c(3, 0, "2026-06-17"), c(3, 1, "Day 3"), c(3, 2, "Museum & Local Food Tour"), c(3, 3, "Hotel Miramar"), c(3, 4, 180, 3), c(3, 5, "No"),
    c(4, 0, "2026-06-18"), c(4, 1, "Day 4"), c(4, 2, "Day Trip to Coast"), c(4, 3, "Seaside Rentals"), c(4, 4, 220, 3), c(4, 5, "Yes"),
    c(5, 0, "2026-06-19"), c(5, 1, "Day 5"), c(5, 2, "Free Day / Shopping"), c(5, 3, "Seaside Rentals"), c(5, 4, 100, 3), c(5, 5, "N/A"),
    c(6, 0, "2026-06-20"), c(6, 1, "Day 6"), c(6, 2, "Return Flight"), c(6, 3, ""), c(6, 4, 380, 3), c(6, 5, "Yes"),
    c(8, 0, "Total Budget", 10), f(8, 4, "SUM(E2:E7)", 4),
  ],
};

const MOVING_CHECKLIST: TemplateDefinition = {
  id: "moving-checklist",
  name: "Moving Checklist",
  category: "Personal",
  description: "Organize your move with tasks, timeline, and status tracking.",
  thumbnail: "\uD83D\uDCE6",
  columnWidths: { 0: 100, 1: 220, 2: 100, 3: 80, 4: 150 },
  frozenRows: 1,
  styles: SHARED_STYLES,
  cells: [
    h(0, 0, "When"), h(0, 1, "Task"), h(0, 2, "Category"), h(0, 3, "Done?"), h(0, 4, "Notes"),
    c(1, 0, "8 Weeks", 1), c(1, 1, "", 1), c(1, 2, "", 1), c(1, 3, "", 1), c(1, 4, "", 1),
    c(2, 0, ""), c(2, 1, "Research moving companies"), c(2, 2, "Planning"), c(2, 3, "Yes", 9),
    c(3, 0, ""), c(3, 1, "Start decluttering"), c(3, 2, "Packing"), c(3, 3, "Yes", 9),
    c(4, 0, "4 Weeks", 1), c(4, 1, "", 1), c(4, 2, "", 1), c(4, 3, "", 1), c(4, 4, "", 1),
    c(5, 0, ""), c(5, 1, "Book moving truck"), c(5, 2, "Logistics"), c(5, 3, "No", 9),
    c(6, 0, ""), c(6, 1, "Change address (USPS)"), c(6, 2, "Admin"), c(6, 3, "No", 9),
    c(7, 0, ""), c(7, 1, "Transfer utilities"), c(7, 2, "Admin"), c(7, 3, "No", 9),
    c(8, 0, "1 Week", 1), c(8, 1, "", 1), c(8, 2, "", 1), c(8, 3, "", 1), c(8, 4, "", 1),
    c(9, 0, ""), c(9, 1, "Pack non-essentials"), c(9, 2, "Packing"), c(9, 3, "No", 9),
    c(10, 0, ""), c(10, 1, "Confirm moving date"), c(10, 2, "Logistics"), c(10, 3, "No", 9),
    c(11, 0, ""), c(11, 1, "Clean current place"), c(11, 2, "Cleaning"), c(11, 3, "No", 9),
  ],
};

// DATA ANALYSIS

const SURVEY_RESULTS: TemplateDefinition = {
  id: "survey-results",
  name: "Survey Results",
  category: "Data Analysis",
  description: "Analyze survey responses with counts, averages, and percentages.",
  thumbnail: "\uD83D\uDCCA",
  columnWidths: { 0: 50, 1: 180, 2: 80, 3: 80, 4: 80, 5: 80, 6: 80, 7: 80 },
  frozenRows: 1,
  styles: SHARED_STYLES,
  cells: [
    h(0, 0, "#"), h(0, 1, "Question"), h(0, 2, "Str Agree"), h(0, 3, "Agree"), h(0, 4, "Neutral"), h(0, 5, "Disagree"), h(0, 6, "Str Disagr"), h(0, 7, "Avg"),
    c(1, 0, 1, 9), c(1, 1, "Product quality is high"), c(1, 2, 45), c(1, 3, 30), c(1, 4, 15), c(1, 5, 8), c(1, 6, 2),
    f(1, 7, "(C2*5+D2*4+E2*3+F2*2+G2*1)/(C2+D2+E2+F2+G2)"),
    c(2, 0, 2, 9), c(2, 1, "Customer service is helpful"), c(2, 2, 38), c(2, 3, 35), c(2, 4, 12), c(2, 5, 10), c(2, 6, 5),
    f(2, 7, "(C3*5+D3*4+E3*3+F3*2+G3*1)/(C3+D3+E3+F3+G3)"),
    c(3, 0, 3, 9), c(3, 1, "Website is easy to use"), c(3, 2, 50), c(3, 3, 28), c(3, 4, 10), c(3, 5, 7), c(3, 6, 5),
    f(3, 7, "(C4*5+D4*4+E4*3+F4*2+G4*1)/(C4+D4+E4+F4+G4)"),
    c(4, 0, 4, 9), c(4, 1, "Would recommend to others"), c(4, 2, 42), c(4, 3, 33), c(4, 4, 10), c(4, 5, 10), c(4, 6, 5),
    f(4, 7, "(C5*5+D5*4+E5*3+F5*2+G5*1)/(C5+D5+E5+F5+G5)"),
    c(6, 0, "", 2), c(6, 1, "Total Responses", 2), f(6, 2, "SUM(C2:G5)"),
    c(7, 0, "", 2), c(7, 1, "Overall Avg Score", 2), f(7, 7, "AVERAGE(H2:H5)"),
  ],
};

const AB_TEST: TemplateDefinition = {
  id: "ab-test",
  name: "A/B Test",
  category: "Data Analysis",
  description: "Compare two variants with visitors, conversions, and statistical significance.",
  thumbnail: "\uD83E\uDDEA",
  columnWidths: { 0: 140, 1: 120, 2: 120, 3: 120, 4: 120, 5: 120 },
  frozenRows: 1,
  styles: SHARED_STYLES,
  cells: [
    h(0, 0, "Metric"), h(0, 1, "Control (A)"), h(0, 2, "Variant (B)"), h(0, 3, "Difference"), h(0, 4, "% Change"), h(0, 5, "Winner"),
    c(1, 0, "Visitors"), c(1, 1, 5000), c(1, 2, 5000), f(1, 3, "C2-B2"), f(1, 4, "(C2-B2)/B2", 5),
    c(2, 0, "Conversions"), c(2, 1, 150), c(2, 2, 195), f(2, 3, "C3-B3"), f(2, 4, "(C3-B3)/B3", 5), f(2, 5, 'IF(C3>B3,"B","A")'),
    c(3, 0, "Conv. Rate"), f(3, 1, "B3/B2", 5), f(3, 2, "C3/C2", 5), f(3, 3, "C4-B4", 5), f(3, 4, "(C4-B4)/B4", 5),
    c(4, 0, "Revenue"), c(4, 1, 7500, 3), c(4, 2, 9750, 3), f(4, 3, "C5-B5", 3), f(4, 4, "(C5-B5)/B5", 5), f(4, 5, 'IF(C5>B5,"B","A")'),
    c(5, 0, "Avg Order Value"), f(5, 1, "B5/B3", 3), f(5, 2, "C5/C3", 3), f(5, 3, "C6-B6", 3), f(5, 4, "(C6-B6)/B6", 5),
    c(7, 0, "Test Duration", 2), c(7, 1, "14 days"),
    c(8, 0, "Sample Size", 2), f(8, 1, "B2+C2"),
  ],
};

const KPI_DASHBOARD: TemplateDefinition = {
  id: "kpi-dashboard",
  name: "KPI Dashboard",
  category: "Data Analysis",
  description: "Track key performance indicators with targets and actual vs. goal.",
  thumbnail: "\uD83D\uDCCA",
  columnWidths: { 0: 180, 1: 100, 2: 100, 3: 100, 4: 100, 5: 100 },
  frozenRows: 1,
  styles: SHARED_STYLES,
  cells: [
    h(0, 0, "KPI"), h(0, 1, "Target"), h(0, 2, "Actual"), h(0, 3, "% of Goal"), h(0, 4, "Status"), h(0, 5, "Trend"),
    c(1, 0, "Monthly Revenue"), c(1, 1, 100000, 3), c(1, 2, 92000, 3), f(1, 3, "C2/B2", 5), f(1, 4, 'IF(C2>=B2,"On Track","Behind")'), c(1, 5, "Up"),
    c(2, 0, "New Customers"), c(2, 1, 200), c(2, 2, 215), f(2, 3, "C3/B3", 5), f(2, 4, 'IF(C3>=B3,"On Track","Behind")'), c(2, 5, "Up"),
    c(3, 0, "Churn Rate"), c(3, 1, 0.05, 5), c(3, 2, 0.038, 5), f(3, 3, "1-(C4/B4)", 5), f(3, 4, 'IF(C4<=B4,"On Track","Behind")'), c(3, 5, "Down"),
    c(4, 0, "NPS Score"), c(4, 1, 70), c(4, 2, 72), f(4, 3, "C5/B5", 5), f(4, 4, 'IF(C5>=B5,"On Track","Behind")'), c(4, 5, "Stable"),
    c(5, 0, "Avg Response Time"), c(5, 1, 2), c(5, 2, 1.8), f(5, 3, "1-(C6/B6)", 5), f(5, 4, 'IF(C6<=B6,"On Track","Behind")'), c(5, 5, "Down"),
    c(6, 0, "Support Tickets Closed"), c(6, 1, 500), c(6, 2, 480), f(6, 3, "C7/B7", 5), f(6, 4, 'IF(C7>=B7,"On Track","Behind")'), c(6, 5, "Stable"),
  ],
};

const DATA_CLEANING: TemplateDefinition = {
  id: "data-cleaning",
  name: "Data Cleaning",
  category: "Data Analysis",
  description: "Template for cleaning raw data with validation columns and status.",
  thumbnail: "\uD83E\uDDF9",
  columnWidths: { 0: 50, 1: 140, 2: 180, 3: 120, 4: 80, 5: 100, 6: 120 },
  frozenRows: 1,
  styles: SHARED_STYLES,
  cells: [
    h(0, 0, "Row"), h(0, 1, "Name (raw)"), h(0, 2, "Email (raw)"), h(0, 3, "Phone (raw)"), h(0, 4, "Valid?"), h(0, 5, "Cleaned Name"), h(0, 6, "Issue"),
    c(1, 0, 1, 9), c(1, 1, " John Smith "), c(1, 2, "john@email.com"), c(1, 3, "555-1234"), c(1, 4, "Yes"), c(1, 5, "John Smith"), c(1, 6, "Trimmed"),
    c(2, 0, 2, 9), c(2, 1, "jane DOE"), c(2, 2, "janedoe"), c(2, 3, "555-5678"), c(2, 4, "No"), c(2, 5, "Jane Doe"), c(2, 6, "Invalid email"),
    c(3, 0, 3, 9), c(3, 1, "Bob"), c(3, 2, "bob@company.com"), c(3, 3, ""), c(3, 4, "No"), c(3, 5, "Bob"), c(3, 6, "Missing phone"),
    c(4, 0, 4, 9), c(4, 1, "alice williams"), c(4, 2, "alice@test.com"), c(4, 3, "555-9012"), c(4, 4, "Yes"), c(4, 5, "Alice Williams"), c(4, 6, "Case fixed"),
    c(6, 0, "Stats", 2),
    c(7, 0, "Total Rows"), f(7, 1, "COUNT(A2:A5)"),
    c(8, 0, "Valid"), f(8, 1, 'COUNTIF(E2:E5,"Yes")'),
    c(9, 0, "Invalid"), f(9, 1, 'COUNTIF(E2:E5,"No")'),
  ],
};

// INVOICES

const BASIC_INVOICE: TemplateDefinition = {
  id: "basic-invoice",
  name: "Basic Invoice",
  category: "Invoices",
  description: "Simple professional invoice with line items and tax calculation.",
  thumbnail: "\uD83D\uDCC4",
  columnWidths: { 0: 50, 1: 250, 2: 80, 3: 100, 4: 120 },
  frozenRows: 0,
  styles: SHARED_STYLES,
  cells: [
    c(0, 0, "INVOICE", 10), c(0, 4, "INV-001", 8),
    c(1, 0, "Date:", 2), c(1, 1, "2026-03-09"), c(1, 3, "Due:", 2), c(1, 4, "2026-04-08"),
    c(3, 0, "From:", 2), c(3, 1, "Your Company Name"),
    c(4, 0, "To:", 2), c(4, 1, "Client Company"),
    h(6, 0, "#"), h(6, 1, "Description"), h(6, 2, "Qty"), h(6, 3, "Rate"), h(6, 4, "Amount"),
    c(7, 0, 1, 9), c(7, 1, "Web Development"), c(7, 2, 40), c(7, 3, 150, 3), f(7, 4, "C8*D8", 3),
    c(8, 0, 2, 9), c(8, 1, "UI/UX Design"), c(8, 2, 20), c(8, 3, 125, 3), f(8, 4, "C9*D9", 3),
    c(9, 0, 3, 9), c(9, 1, "Project Management"), c(9, 2, 10), c(9, 3, 100, 3), f(9, 4, "C10*D10", 3),
    c(11, 3, "Subtotal:", 8), f(11, 4, "SUM(E8:E10)", 4),
    c(12, 3, "Tax (8%):", 7), f(12, 4, "E12*0.08", 3),
    c(13, 3, "TOTAL:", 10), f(13, 4, "E12+E13", 4),
    c(15, 0, "Notes:", 2), c(15, 1, "Payment due within 30 days. Thank you for your business!"),
  ],
};

const FREELANCER_INVOICE: TemplateDefinition = {
  id: "freelancer-invoice",
  name: "Freelancer Invoice",
  category: "Invoices",
  description: "Hourly-rate invoice for freelancers with time tracking.",
  thumbnail: "\uD83D\uDCBC",
  columnWidths: { 0: 100, 1: 200, 2: 80, 3: 100, 4: 120 },
  frozenRows: 0,
  styles: SHARED_STYLES,
  cells: [
    c(0, 0, "FREELANCE INVOICE", 10),
    c(1, 0, "From:", 2), c(1, 1, "Your Name"), c(1, 3, "Invoice #:", 2), c(1, 4, "FL-2026-001"),
    c(2, 0, "Email:", 2), c(2, 1, "you@email.com"), c(2, 3, "Date:", 2), c(2, 4, "2026-03-09"),
    c(3, 0, "To:", 2), c(3, 1, "Client Name"), c(3, 3, "Due:", 2), c(3, 4, "2026-03-23"),
    h(5, 0, "Date"), h(5, 1, "Task Description"), h(5, 2, "Hours"), h(5, 3, "Rate"), h(5, 4, "Amount"),
    c(6, 0, "2026-03-01"), c(6, 1, "Initial consultation"), c(6, 2, 2), c(6, 3, 85, 3), f(6, 4, "C7*D7", 3),
    c(7, 0, "2026-03-03"), c(7, 1, "Design mockups"), c(7, 2, 6), c(7, 3, 85, 3), f(7, 4, "C8*D8", 3),
    c(8, 0, "2026-03-05"), c(8, 1, "Development work"), c(8, 2, 8), c(8, 3, 85, 3), f(8, 4, "C9*D9", 3),
    c(9, 0, "2026-03-08"), c(9, 1, "Revisions & testing"), c(9, 2, 4), c(9, 3, 85, 3), f(9, 4, "C10*D10", 3),
    c(11, 2, "Total Hours:", 8), f(11, 4, "SUM(C7:C10)"),
    c(12, 3, "TOTAL:", 10), f(12, 4, "SUM(E7:E10)", 4),
  ],
};

const PURCHASE_ORDER: TemplateDefinition = {
  id: "purchase-order",
  name: "Purchase Order",
  category: "Invoices",
  description: "Standard purchase order with vendor info and delivery details.",
  thumbnail: "\uD83D\uDED2",
  columnWidths: { 0: 80, 1: 200, 2: 80, 3: 100, 4: 120 },
  frozenRows: 0,
  styles: SHARED_STYLES,
  cells: [
    c(0, 0, "PURCHASE ORDER", 10), c(0, 4, "PO-2026-001", 8),
    c(1, 0, "Date:", 2), c(1, 1, "2026-03-09"), c(1, 3, "Ship By:", 2), c(1, 4, "2026-03-20"),
    c(3, 0, "Vendor:", 2), c(3, 1, "Supplier Co."),
    c(4, 0, "Ship To:", 2), c(4, 1, "Your Address"),
    h(6, 0, "Item #"), h(6, 1, "Description"), h(6, 2, "Qty"), h(6, 3, "Unit Price"), h(6, 4, "Total"),
    c(7, 0, "P-001"), c(7, 1, "Component A"), c(7, 2, 100), c(7, 3, 5.50, 3), f(7, 4, "C8*D8", 3),
    c(8, 0, "P-002"), c(8, 1, "Component B"), c(8, 2, 50), c(8, 3, 12.00, 3), f(8, 4, "C9*D9", 3),
    c(9, 0, "P-003"), c(9, 1, "Component C"), c(9, 2, 200), c(9, 3, 2.25, 3), f(9, 4, "C10*D10", 3),
    c(11, 3, "Subtotal:", 8), f(11, 4, "SUM(E8:E10)", 4),
    c(12, 3, "Shipping:", 7), c(12, 4, 50, 3),
    c(13, 3, "TOTAL:", 10), f(13, 4, "E12+E13", 4),
    c(15, 0, "Terms:", 2), c(15, 1, "Net 30"),
  ],
};

const RECEIPT: TemplateDefinition = {
  id: "receipt",
  name: "Receipt",
  category: "Invoices",
  description: "Simple sales receipt for recording payments received.",
  thumbnail: "\uD83E\uDDFE",
  columnWidths: { 0: 50, 1: 220, 2: 80, 3: 100 },
  frozenRows: 0,
  styles: SHARED_STYLES,
  cells: [
    c(0, 0, "RECEIPT", 10),
    c(1, 0, "Receipt #:", 2), c(1, 1, "R-001"), c(1, 2, "Date:", 2), c(1, 3, "2026-03-09"),
    c(2, 0, "Received from:", 2), c(2, 1, "Customer Name"),
    c(3, 0, "Payment:", 2), c(3, 1, "Credit Card"),
    h(5, 0, "#"), h(5, 1, "Item"), h(5, 2, "Qty"), h(5, 3, "Price"),
    c(6, 0, 1, 9), c(6, 1, "Product A"), c(6, 2, 2), c(6, 3, 29.99, 3),
    c(7, 0, 2, 9), c(7, 1, "Product B"), c(7, 2, 1), c(7, 3, 49.99, 3),
    c(8, 0, 3, 9), c(8, 1, "Product C"), c(8, 2, 3), c(8, 3, 9.99, 3),
    c(10, 2, "Subtotal:", 8), f(10, 3, "SUM(D7:D9)", 3),
    c(11, 2, "Tax:", 7), f(11, 3, "D11*0.08", 3),
    c(12, 2, "TOTAL:", 10), f(12, 3, "D11+D12", 4),
    c(14, 0, "Thank you for your purchase!", 2),
  ],
};

// CALENDARS

const MONTHLY_CALENDAR: TemplateDefinition = {
  id: "monthly-calendar",
  name: "Monthly Calendar",
  category: "Calendars",
  description: "Visual monthly calendar grid for planning and scheduling.",
  thumbnail: "\uD83D\uDCC6",
  columnWidths: { 0: 100, 1: 100, 2: 100, 3: 100, 4: 100, 5: 100, 6: 100 },
  frozenRows: 2,
  styles: SHARED_STYLES,
  cells: [
    c(0, 0, "March 2026", 10), c(0, 1, null), c(0, 2, null), c(0, 3, null), c(0, 4, null), c(0, 5, null), c(0, 6, null),
    h(1, 0, "Sun"), h(1, 1, "Mon"), h(1, 2, "Tue"), h(1, 3, "Wed"), h(1, 4, "Thu"), h(1, 5, "Fri"), h(1, 6, "Sat"),
    c(2, 0, 1, 2), c(2, 1, 2, 2), c(2, 2, 3, 2), c(2, 3, 4, 2), c(2, 4, 5, 2), c(2, 5, 6, 2), c(2, 6, 7, 2),
    c(3, 0, 8, 2), c(3, 1, 9, 2), c(3, 2, 10, 2), c(3, 3, 11, 2), c(3, 4, 12, 2), c(3, 5, 13, 2), c(3, 6, 14, 2),
    c(4, 0, 15, 2), c(4, 1, 16, 2), c(4, 2, 17, 2), c(4, 3, 18, 2), c(4, 4, 19, 2), c(4, 5, 20, 2), c(4, 6, 21, 2),
    c(5, 0, 22, 2), c(5, 1, 23, 2), c(5, 2, 24, 2), c(5, 3, 25, 2), c(5, 4, 26, 2), c(5, 5, 27, 2), c(5, 6, 28, 2),
    c(6, 0, 29, 2), c(6, 1, 30, 2), c(6, 2, 31, 2),
  ],
};

const EVENT_PLANNER: TemplateDefinition = {
  id: "event-planner",
  name: "Event Planner",
  category: "Calendars",
  description: "Plan events with date, time, venue, budget, and RSVP tracking.",
  thumbnail: "\uD83C\uDF89",
  columnWidths: { 0: 100, 1: 160, 2: 80, 3: 140, 4: 100, 5: 80, 6: 80 },
  frozenRows: 1,
  styles: SHARED_STYLES,
  cells: [
    h(0, 0, "Date"), h(0, 1, "Event"), h(0, 2, "Time"), h(0, 3, "Venue"), h(0, 4, "Budget"), h(0, 5, "RSVPs"), h(0, 6, "Status"),
    c(1, 0, "2026-03-15"), c(1, 1, "Team Building"), c(1, 2, "2:00 PM"), c(1, 3, "City Park"), c(1, 4, 500, 3), c(1, 5, 20), c(1, 6, "Confirmed"),
    c(2, 0, "2026-03-22"), c(2, 1, "Product Launch"), c(2, 2, "10:00 AM"), c(2, 3, "Convention Center"), c(2, 4, 5000, 3), c(2, 5, 150), c(2, 6, "Planning"),
    c(3, 0, "2026-04-01"), c(3, 1, "Quarterly Review"), c(3, 2, "9:00 AM"), c(3, 3, "Board Room"), c(3, 4, 200, 3), c(3, 5, 12), c(3, 6, "Confirmed"),
    c(4, 0, "2026-04-10"), c(4, 1, "Client Dinner"), c(4, 2, "7:00 PM"), c(4, 3, "Restaurant"), c(4, 4, 1200, 3), c(4, 5, 8), c(4, 6, "Pending"),
    c(6, 0, "Total Budget", 10), f(6, 4, "SUM(E2:E5)", 4), f(6, 5, "SUM(F2:F5)"),
  ],
};

const CONTENT_CALENDAR: TemplateDefinition = {
  id: "content-calendar",
  name: "Content Calendar",
  category: "Calendars",
  description: "Plan content publishing schedule across platforms and channels.",
  thumbnail: "\uD83D\uDCF1",
  columnWidths: { 0: 100, 1: 180, 2: 100, 3: 100, 4: 100, 5: 100 },
  frozenRows: 1,
  styles: SHARED_STYLES,
  cells: [
    h(0, 0, "Date"), h(0, 1, "Title / Topic"), h(0, 2, "Platform"), h(0, 3, "Type"), h(0, 4, "Author"), h(0, 5, "Status"),
    c(1, 0, "2026-03-10"), c(1, 1, "Product Update Blog"), c(1, 2, "Website"), c(1, 3, "Blog Post"), c(1, 4, "Alice"), c(1, 5, "Published"),
    c(2, 0, "2026-03-11"), c(2, 1, "Feature Highlight"), c(2, 2, "Twitter/X"), c(2, 3, "Thread"), c(2, 4, "Bob"), c(2, 5, "Scheduled"),
    c(3, 0, "2026-03-12"), c(3, 1, "Tutorial: Getting Started"), c(3, 2, "YouTube"), c(3, 3, "Video"), c(3, 4, "Carol"), c(3, 5, "In Progress"),
    c(4, 0, "2026-03-14"), c(4, 1, "Customer Spotlight"), c(4, 2, "LinkedIn"), c(4, 3, "Article"), c(4, 4, "David"), c(4, 5, "Draft"),
    c(5, 0, "2026-03-15"), c(5, 1, "Weekend Tips"), c(5, 2, "Instagram"), c(5, 3, "Carousel"), c(5, 4, "Eve"), c(5, 5, "Planned"),
    c(6, 0, "2026-03-17"), c(6, 1, "Weekly Newsletter"), c(6, 2, "Email"), c(6, 3, "Newsletter"), c(6, 4, "Alice"), c(6, 5, "Draft"),
  ],
};

const SHIFT_SCHEDULE: TemplateDefinition = {
  id: "shift-schedule",
  name: "Shift Schedule",
  category: "Calendars",
  description: "Weekly employee shift schedule with morning, afternoon, and night slots.",
  thumbnail: "\uD83D\uDD52",
  columnWidths: { 0: 80, 1: 100, 2: 100, 3: 100, 4: 100, 5: 100, 6: 100, 7: 100 },
  frozenRows: 1,
  styles: SHARED_STYLES,
  cells: [
    h(0, 0, "Shift"), h(0, 1, "Monday"), h(0, 2, "Tuesday"), h(0, 3, "Wednesday"), h(0, 4, "Thursday"), h(0, 5, "Friday"), h(0, 6, "Saturday"), h(0, 7, "Sunday"),
    c(1, 0, "Morning", 1), c(1, 1, ""), c(1, 2, ""), c(1, 3, ""), c(1, 4, ""), c(1, 5, ""), c(1, 6, ""), c(1, 7, ""),
    c(2, 0, "6AM-2PM", 9), c(2, 1, "Alice"), c(2, 2, "Bob"), c(2, 3, "Alice"), c(2, 4, "Carol"), c(2, 5, "David"), c(2, 6, "Eve"), c(2, 7, "Alice"),
    c(3, 0, "Afternoon", 1), c(3, 1, ""), c(3, 2, ""), c(3, 3, ""), c(3, 4, ""), c(3, 5, ""), c(3, 6, ""), c(3, 7, ""),
    c(4, 0, "2PM-10PM", 9), c(4, 1, "Bob"), c(4, 2, "Carol"), c(4, 3, "David"), c(4, 4, "Alice"), c(4, 5, "Eve"), c(4, 6, "Bob"), c(4, 7, "Carol"),
    c(5, 0, "Night", 1), c(5, 1, ""), c(5, 2, ""), c(5, 3, ""), c(5, 4, ""), c(5, 5, ""), c(5, 6, ""), c(5, 7, ""),
    c(6, 0, "10PM-6AM", 9), c(6, 1, "Carol"), c(6, 2, "David"), c(6, 3, "Eve"), c(6, 4, "Bob"), c(6, 5, "Alice"), c(6, 6, "Carol"), c(6, 7, "David"),
  ],
};

// ── Registry ──────────────────────────────────────────────────

const ALL_TEMPLATES: TemplateDefinition[] = [
  // Budget & Finance
  MONTHLY_BUDGET, ANNUAL_BUDGET, EXPENSE_TRACKER, SAVINGS_GOAL,
  // Business
  SALES_PIPELINE, CRM_TRACKER, MEETING_MINUTES, EMPLOYEE_DIRECTORY,
  // Project Management
  GANTT_CHART, TASK_TRACKER, SPRINT_BOARD, RISK_REGISTER,
  // Education
  GRADE_TRACKER, ATTENDANCE_SHEET, COURSE_PLANNER, STUDY_SCHEDULE,
  // Personal
  MEAL_PLANNER, WORKOUT_LOG, TRAVEL_ITINERARY, MOVING_CHECKLIST,
  // Data Analysis
  SURVEY_RESULTS, AB_TEST, KPI_DASHBOARD, DATA_CLEANING,
  // Invoices
  BASIC_INVOICE, FREELANCER_INVOICE, PURCHASE_ORDER, RECEIPT,
  // Calendars
  MONTHLY_CALENDAR, EVENT_PLANNER, CONTENT_CALENDAR, SHIFT_SCHEDULE,
];

// ── Public API ────────────────────────────────────────────────

export function getTemplates(): TemplateDefinition[] {
  return ALL_TEMPLATES;
}

export function getByCategory(category: TemplateCategory): TemplateDefinition[] {
  return ALL_TEMPLATES.filter(t => t.category === category);
}

export function getById(id: string): TemplateDefinition | undefined {
  return ALL_TEMPLATES.find(t => t.id === id);
}

/**
 * Apply a template to the sheet store. Creates a new sheet with the
 * template's cells, styles, column widths, and frozen rows.
 */
export function applyTemplate(
  loadSheets: (
    sheets: Sheet[],
    styles: CellStyle[],
    activeIndex: number,
    pivotConfigs?: PivotTableConfig[],
    slicers?: SlicerConfig[],
    scenarios?: Scenario[],
    options?: { trust?: "external" | "trusted" | "inherit" },
  ) => void,
  templateId: string,
): boolean {
  const template = getById(templateId);
  if (!template) return false;

  const sheet = createSheet(generateSheetId(), template.name);

  // Set column widths
  for (const [colStr, width] of Object.entries(template.columnWidths)) {
    sheet.columns.set(Number(colStr), { width });
  }

  // Set frozen rows
  sheet.frozenRows = template.frozenRows;

  // Populate cells
  for (const entry of template.cells) {
    const key = cellKey(entry.row, entry.col);
    const cell: Cell = { value: entry.value };
    if (entry.formula) {
      cell.formula = entry.formula;
      cell.value = null;
    }
    if (entry.styleIndex !== undefined) {
      cell.styleIndex = entry.styleIndex;
    }
    sheet.cells.set(key, cell);
  }

  // Trusted source: templates are bundled with the app, not user-supplied files.
  loadSheets([sheet], template.styles.map(style => ({ ...style })), 0, undefined, undefined, undefined, { trust: "trusted" });
  return true;
}
