package domain

import (
	"context"
	"time"
)

// TransactionCode links one bulk-transfer payment row to the timesheets it
// pays. A code is minted (and persisted) when the Chuyển lô MBank workbook is
// generated: the row's "Nội dung chuyển khoản" carries the bare code, so the
// bank's result file — which echoes that content per row — can be traced back
// to the exact (employee, timesheet ids, amount, window) tuple.
type TransactionCode struct {
	ID        uint      `json:"id" gorm:"primaryKey;type:bigint unsigned"`
	Code      string    `json:"code" gorm:"size:36;uniqueIndex;not null"`
	Data      []byte    `json:"data" gorm:"type:json;not null"`
	CreatedAt time.Time `json:"created_at"`
	UpdatedAt time.Time `json:"updated_at"`
}

// TransactionCodeData is the JSON payload stored in TransactionCode.Data.
// One flow is populated per code; this repo currently only mints
// bulk-transfer codes.
type TransactionCodeData struct {
	BulkTransfer *BulkTransferPayData `json:"bulk_transfer,omitempty"`
}

// BulkTransferPayData captures everything one Chuyển lô beneficiary row paid:
// whose timesheets, which window, and the transferred amount.
type BulkTransferPayData struct {
	EmployeeID   uint      `json:"employee_id"`
	TimesheetIDs []uint    `json:"timesheet_ids"`
	Amount       int64     `json:"amount"`
	FromDate     time.Time `json:"from_date"`
	ToDate       time.Time `json:"to_date"`
}

// GetTimesheetIDs returns the paid timesheet ids, nil when no bulk-transfer
// payload is stored.
func (t *TransactionCodeData) GetTimesheetIDs() []uint {
	if t.BulkTransfer == nil {
		return nil
	}
	return t.BulkTransfer.TimesheetIDs
}

// GetEmployeeID returns the paid employee, 0 when no bulk-transfer payload is
// stored.
func (t *TransactionCodeData) GetEmployeeID() uint {
	if t.BulkTransfer == nil {
		return 0
	}
	return t.BulkTransfer.EmployeeID
}

// TransactionCodeRepository persists transaction codes. Codes are written
// before the workbook leaves the server (a download whose codes were not
// recorded can never be traced back) and looked up in batch when the bank
// result file arrives.
type TransactionCodeRepository interface {
	// CreateBatch inserts every code in one write; the unique index on code
	// makes a collision fail loudly rather than mint an untraceable row.
	CreateBatch(ctx context.Context, codes []*TransactionCode) error
	// GetByCodes returns the codes found among the given values in one
	// indexed query; unknown values are simply absent from the result.
	GetByCodes(ctx context.Context, codes []string) ([]*TransactionCode, error)
}
