package timeutil

import "time"

// ParseBusinessDate parses a date-only string ("2006-01-02") in time.Local.
//
// Locality decision (single source of truth): business dates are parsed in
// time.Local, never UTC and never the pinned clock timezone, because the MySQL
// DSN uses loc=Local — the driver converts every time.Time to time.Local on
// the wire. Parsing a stored date in any other location shifts the calendar
// day by the UTC offset (e.g. +7h on a UTC+7 box configured with a UTC
// container timezone), so day-boundary lookups and validations read the wrong
// day. Precedents: bcc_import_lifecycle.go prepareImportContext (loc=Local
// month-start), timesheet_query_repository.go dayBoundsInDateLocation
// (UTC→Local day window), timesheet_entry_table.go.
func ParseBusinessDate(value string) (time.Time, error) {
	return time.ParseInLocation(DateFormat, value, time.Local)
}
