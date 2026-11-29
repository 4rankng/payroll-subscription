package billing

import (
	"fmt"
	"io"
	"math"
	"strconv"
	"strings"

	"api-server/internal/pkg/excelkit"

	"github.com/xuri/excelize/v2"
)

// ParsedTransferRow is one payment row from an uploaded bank-transfer result
// workbook. Identity is CCCD when the file carries that column (the founder's
// weekly-payment convention); the bank formats (MBank "Kết quả giao dịch"
// statement, OnePay eMB_BulkPayment) carry no CCCD, so those rows are keyed
// by the beneficiary account number instead. Amount is VND; reference is the
// optional bank transaction reference preserved onto the timesheet.
type ParsedTransferRow struct {
	RowNumber     int    `json:"row"`
	CCCD          string `json:"cccd,omitempty"`
	AccountNumber string `json:"account_number,omitempty"`
	FullName      string `json:"full_name,omitempty"`
	Amount        int64  `json:"amount"`
	Reference     string `json:"reference,omitempty"`
}

// ParseTransferResultExcel reads the uploaded workbook, auto-detecting the
// format:
//
//   - CCCD convention: a header row with a "CCCD" column; amount recognised
//     by "số tiền"/"amount"/"thanh toán", reference by
//     "tham chiếu"/"reference", name by "họ tên"/"ho ten"/"name".
//   - MBank "Kết quả giao dịch" statement: banner block then a header row
//     located by header text (account, amount, transaction code, status).
//   - OnePay eMB_BulkPayment workbook: header row with "số tài khoản",
//     "số tiền" and "nội dung chuyển khoản" (this is the layout the Chuyển
//     lô export itself produces, so its output round-trips).
//
// Header cells are matched case/whitespace/NFD-insensitively. Row numbers
// are 1-based Excel row numbers so per-row failures point straight at the
// file.
func ParseTransferResultExcel(r io.Reader) ([]ParsedTransferRow, error) {
	f, err := excelize.OpenReader(r)
	if err != nil {
		return nil, fmt.Errorf("transfer result: open workbook: %w", err)
	}
	defer f.Close()

	sheets := f.GetSheetList()
	if len(sheets) == 0 {
		return nil, fmt.Errorf("transfer result: workbook has no sheets")
	}

	rows, err := f.GetRows(sheets[0], excelize.Options{RawCellValue: false})
	if err != nil {
		return nil, fmt.Errorf("transfer result: read rows: %w", err)
	}

	if row, err := parseCCCDRows(rows); err == nil {
		return row, nil
	}
	if row, err := parseMBankStatementRows(rows); err == nil {
		return row, nil
	}
	if row, err := parseOnePayRows(rows); err == nil {
		return row, nil
	}
	return nil, fmt.Errorf("transfer result: không nhận dạng được định dạng file (thiếu cột CCCD / không phải file MBank – Kết quả giao dịch / không phải eMB_BulkPayment)")
}

// parseCCCDRows parses the CCCD-keyed convention; it fails when no header
// row carries a "CCCD" column.
func parseCCCDRows(rows [][]string) ([]ParsedTransferRow, error) {
	colCCCD, colAmount, colRef, colName, headerRow := -1, -1, -1, -1, -1
	for i, row := range rows {
		for j, cell := range row {
			norm := normalizeHeader(cell)
			if norm == "" {
				continue
			}
			if norm == "cccd" {
				colCCCD, headerRow = j, i
			} else if colAmount < 0 && isAmountHeader(norm) {
				colAmount = j
			} else if colRef < 0 && isReferenceHeader(norm) {
				colRef = j
			} else if colName < 0 && isNameHeader(norm) {
				colName = j
			}
		}
		if colCCCD >= 0 {
			break
		}
	}
	if colCCCD < 0 {
		return nil, fmt.Errorf("transfer result: no CCCD column found in header")
	}

	var out []ParsedTransferRow
	for i := headerRow + 1; i < len(rows); i++ {
		row := rows[i]
		cccd := cellAt(row, colCCCD)
		if normalizeHeader(cccd) == "" {
			continue // blank separator row
		}
		rowNum := i + 1
		amount, parseErr := parseVND(cellAt(row, colAmount))
		if parseErr != nil {
			return nil, fmt.Errorf("transfer result: row %d: unreadable amount: %w", rowNum, parseErr)
		}
		out = append(out, ParsedTransferRow{
			RowNumber: rowNum,
			CCCD:      strings.TrimSpace(cccd),
			FullName:  strings.TrimSpace(cellAt(row, colName)),
			Amount:    amount,
			Reference: strings.TrimSpace(cellAt(row, colRef)),
		})
	}
	return out, nil
}

// parseMBankStatementRows parses the MBank "Kết quả giao dịch" statement:
// rows below the header row located by header text. The payment-detail
// column carries the transaction code used as the payment reference.
func parseMBankStatementRows(rows [][]string) ([]ParsedTransferRow, error) {
	headerRow, cols, ok := excelkit.LocateMBankStatementHeader(rows)
	if !ok {
		return nil, fmt.Errorf("transfer result: no MBank statement header row found")
	}

	statementCell := func(row []string, col int) string {
		if col < 0 || col >= len(row) {
			return ""
		}
		return strings.TrimSpace(row[col])
	}

	out := make([]ParsedTransferRow, 0)
	for i := headerRow + 1; i < len(rows); i++ {
		row := rows[i]
		accountNumber := statementCell(row, cols.AccountNumber)
		transactionCode := statementCell(row, cols.TransactionCode)
		if accountNumber == "" && transactionCode == "" {
			continue // statement exports pad short rows heavily
		}
		if accountNumber == "" {
			continue // banner residue without a beneficiary
		}
		rowNum := i + 1
		amount, parseErr := parseVND(statementCell(row, cols.Amount))
		if parseErr != nil {
			return nil, fmt.Errorf("transfer result: row %d: unreadable amount: %w", rowNum, parseErr)
		}
		out = append(out, ParsedTransferRow{
			RowNumber:     rowNum,
			AccountNumber: accountNumber,
			FullName:      statementCell(row, cols.AccountName),
			Amount:        amount,
			Reference:     transactionCode,
		})
	}
	if len(out) == 0 {
		return nil, fmt.Errorf("transfer result: MBank statement carries no data rows")
	}
	return out, nil
}

// parseOnePayRows parses an OnePay eMB_BulkPayment workbook (the layout the
// Chuyển lô export produces): header row with "số tài khoản", "số tiền" and
// "nội dung chuyển khoản", then one beneficiary row per transfer.
func parseOnePayRows(rows [][]string) ([]ParsedTransferRow, error) {
	colAccount, colName, colAmount, colDetail, headerRow := -1, -1, -1, -1, -1
	for i, row := range rows {
		for j, cell := range row {
			norm := normalizeStatementHeader(cell)
			switch {
			case colAccount < 0 && strings.Contains(norm, "số tài khoản"):
				colAccount, headerRow = j, i
			case colName < 0 && strings.Contains(norm, "tên người thụ hưởng"):
				colName = j
			case colAmount < 0 && strings.Contains(norm, "số tiền"):
				colAmount = j
			case colDetail < 0 && strings.Contains(norm, "nội dung chuyển khoản"):
				colDetail = j
			}
		}
		if colAccount >= 0 && colAmount >= 0 && colDetail >= 0 {
			break
		}
	}
	if colAccount < 0 || colAmount < 0 || colDetail < 0 {
		return nil, fmt.Errorf("transfer result: no eMB_BulkPayment header row found")
	}

	var out []ParsedTransferRow
	for i := headerRow + 1; i < len(rows); i++ {
		row := rows[i]
		accountNumber := strings.TrimSpace(cellAt(row, colAccount))
		if accountNumber == "" {
			continue // blank separator row
		}
		rowNum := i + 1
		amount, parseErr := parseVND(cellAt(row, colAmount))
		if parseErr != nil {
			return nil, fmt.Errorf("transfer result: row %d: unreadable amount: %w", rowNum, parseErr)
		}
		out = append(out, ParsedTransferRow{
			RowNumber:     rowNum,
			AccountNumber: accountNumber,
			FullName:      strings.TrimSpace(cellAt(row, colName)),
			Amount:        amount,
			Reference:     strings.TrimSpace(cellAt(row, colDetail)),
		})
	}
	if len(out) == 0 {
		return nil, fmt.Errorf("transfer result: eMB_BulkPayment workbook carries no data rows")
	}
	return out, nil
}

// normalizeStatementHeader matches OnePay header cells the same way the MBank
// statement locator does: NFC-normalized, lower-cased, whitespace collapsed —
// Vietnamese exports may arrive NFD.
func normalizeStatementHeader(s string) string {
	return excelkit.NormalizeStatementHeader(s)
}

func cellAt(row []string, col int) string {
	if col < 0 || col >= len(row) {
		return ""
	}
	return row[col]
}

func normalizeHeader(s string) string {
	return strings.ToLower(strings.TrimSpace(s))
}

func isAmountHeader(norm string) bool {
	return norm == "amount" || strings.Contains(norm, "số tiền") ||
		strings.Contains(norm, "thanh toan") || strings.Contains(norm, "thanh toán")
}

func isReferenceHeader(norm string) bool {
	return strings.Contains(norm, "tham chiếu") || strings.Contains(norm, "tham chieu") ||
		strings.Contains(norm, "reference")
}

func isNameHeader(norm string) bool {
	return norm == "họ tên" || norm == "ho ten" || norm == "fullname" || norm == "full name" || norm == "name"
}

// parseVND accepts "1234567", "1.234.567", "1,234,567" and " 1 234 567 đ".
func parseVND(s string) (int64, error) {
	clean := strings.Map(func(r rune) rune {
		switch r {
		case '.', ',', ' ', '₫', 'đ':
			return -1
		}
		return r
	}, strings.TrimSpace(s))
	if clean == "" {
		return 0, nil
	}
	v, err := strconv.ParseFloat(clean, 64)
	if err != nil || v < 0 || v > math.MaxInt64 {
		return 0, fmt.Errorf("not a valid VND amount: %q", s)
	}
	return int64(v), nil
}
