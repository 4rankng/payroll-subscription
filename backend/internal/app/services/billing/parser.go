package billing

import (
	"fmt"
	"io"
	"math"
	"regexp"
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
// For MBank statement exports carrying a status column, BankFailed is true
// whenever the bank did not report a completed transfer.
type ParsedTransferRow struct {
	RowNumber     int    `json:"row"`
	CCCD          string `json:"cccd,omitempty"`
	AccountNumber string `json:"account_number,omitempty"`
	FullName      string `json:"full_name,omitempty"`
	Amount        int64  `json:"amount"`
	Reference     string `json:"reference,omitempty"`
	BankStatus    string `json:"bank_status,omitempty"`
	BankFailed    bool   `json:"bank_failed,omitempty"`
	BankError     string `json:"bank_error,omitempty"`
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
	f, err := excelkit.OpenReader(r)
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
		cCCCD, cAmount, cRef, cName := -1, -1, -1, -1
		for j, cell := range row {
			norm := normalizeHeader(cell)
			if norm == "" {
				continue
			}
			if norm == "cccd" {
				cCCCD = j
			} else if cAmount < 0 && isAmountHeader(norm) {
				cAmount = j
			} else if cRef < 0 && isReferenceHeader(norm) {
				cRef = j
			} else if cName < 0 && isNameHeader(norm) {
				cName = j
			}
		}
		if cCCCD >= 0 {
			colCCCD, colAmount, colRef, colName, headerRow = cCCCD, cAmount, cRef, cName, i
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
		statusStr := statementCell(row, cols.Status)
		bankRefOrErr := statementCell(row, cols.BankRef)
		bankFailed := !isMBankStatusSuccess(statusStr)
		bankError := ""
		if bankFailed {
			bankError = bankRefOrErr
		}
		out = append(out, ParsedTransferRow{
			RowNumber:     rowNum,
			AccountNumber: accountNumber,
			FullName:      statementCell(row, cols.AccountName),
			Amount:        amount,
			Reference:     transactionCode,
			BankStatus:    statusStr,
			BankFailed:    bankFailed,
			BankError:     bankError,
		})
	}
	if len(out) == 0 {
		return nil, fmt.Errorf("transfer result: MBank statement carries no data rows")
	}
	return out, nil
}

// isMBankStatusSuccess reports whether an MBank statement status cell
// represents a completed transfer. Failure phrases are checked before
// success phrases so "Không thành công" is never misread as "Thành công".
func isMBankStatusSuccess(statusStr string) bool {
	normalized := normalizeStatementHeader(statusStr)
	if normalized == "" {
		return false
	}
	for _, fail := range []string{
		"không thành công", "khong thanh cong",
		"thất bại", "that bai",
		"từ chối", "tu choi",
		"hủy", "huy",
		"failed", "fail", "error", "lỗi", "loi", "rejected", "canceled", "cancelled",
	} {
		if strings.Contains(normalized, fail) {
			return false
		}
	}
	for _, ok := range []string{"thành công", "thanh cong", "success", "completed", "đã chuyển", "da chuyen"} {
		if strings.Contains(normalized, ok) {
			return true
		}
	}
	return false
}

// parseOnePayRows parses an OnePay eMB_BulkPayment workbook (the layout the
// Chuyển lô export produces): header row with "số tài khoản" (or "số tk"),
// "số tiền" and "nội dung chuyển khoản" (or "nội dung"), then one
// beneficiary row per transfer.
func parseOnePayRows(rows [][]string) ([]ParsedTransferRow, error) {
	colAccount, colName, colAmount, colDetail, headerRow := -1, -1, -1, -1, -1
	for i, row := range rows {
		cAccount, cName, cAmount, cDetail := -1, -1, -1, -1
		for j, cell := range row {
			norm := normalizeStatementHeader(cell)
			switch {
			case strings.Contains(norm, "ngân hàng thụ hưởng"):
				// Skip beneficiary bank column so it does not claim Name.
			case cAccount < 0 && (strings.Contains(norm, "số tài khoản") || strings.Contains(norm, "số tk")):
				cAccount = j
			case cAmount < 0 && strings.Contains(norm, "số tiền"):
				cAmount = j
			case cDetail < 0 && (strings.Contains(norm, "nội dung chuyển khoản") || strings.Contains(norm, "nội dung") || strings.Contains(norm, "chi tiết thanh toán")):
				cDetail = j
			case cName < 0 && (strings.Contains(norm, "tên người thụ hưởng") || strings.Contains(norm, "thụ hưởng") || strings.Contains(norm, "tên")):
				cName = j
			}
		}
		if cAccount >= 0 && cAmount >= 0 && cDetail >= 0 {
			colAccount, colName, colAmount, colDetail, headerRow = cAccount, cName, cAmount, cDetail, i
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

var (
	dotDecimalVND   = regexp.MustCompile(`^\d+(?:,\d{3})*\.\d{1,2}$`)
	commaDecimalVND = regexp.MustCompile(`^\d+(?:\.\d{3})*,\d{1,2}$`)
	currencySuffix  = regexp.MustCompile(`(?i)\b(vn[dđ])\b`)
)

// parseVND accepts integer and bank-formatted VND amounts: "1234567",
// "1.234.567", "1,234,567", "930000.0", "1,500,000.00", "1.500.000,00",
// "2 000 000 ₫", and "1,500,000 VND".
func parseVND(s string) (int64, error) {
	trimmed := currencySuffix.ReplaceAllString(strings.TrimSpace(s), "")
	compact := strings.Map(func(r rune) rune {
		switch r {
		case ' ', '\u00a0', '₫', 'đ', 'Đ':
			return -1
		}
		return r
	}, trimmed)
	if compact == "" {
		return 0, nil
	}

	var normalized string
	switch {
	case dotDecimalVND.MatchString(compact):
		normalized = strings.ReplaceAll(compact, ",", "")
	case commaDecimalVND.MatchString(compact):
		normalized = strings.ReplaceAll(strings.ReplaceAll(compact, ".", ""), ",", ".")
	default:
		normalized = strings.NewReplacer(".", "", ",", "").Replace(compact)
	}

	v, err := strconv.ParseFloat(normalized, 64)
	if err != nil || math.IsNaN(v) || math.IsInf(v, 0) || v < 0 || v > math.MaxInt64 {
		return 0, fmt.Errorf("not a valid VND amount: %q", s)
	}
	return int64(math.Round(v)), nil
}
