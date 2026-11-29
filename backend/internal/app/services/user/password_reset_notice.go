package user

import (
	"context"
	"fmt"
	"html"
	"time"

	"api-server/internal/domain"
)

// First-time password reset notices (PAYSUB-65): when the bulk job resets a
// never-logged-in account to the default password, the user is told by email
// that the reset happened and what to do next. Per the platform's posture
// (password-reset mails carry magic links, account creation returns the
// default password to the admin only) the notice never contains a password.

const resetNoticeSendTimeout = 10 * time.Second

// buildResetNoticeMessage composes the notice for one reset user.
func buildResetNoticeMessage(toEmail, toName, username, fromEmail string) (*domain.EmailMessage, error) {
	from, err := domain.ParseEmailAddress(fromEmail)
	if err != nil {
		return nil, fmt.Errorf("reset notice: invalid from address: %w", err)
	}
	to := domain.EmailAddress{Name: toName, Address: toEmail}

	subject := "Đặt lại mật khẩu đăng nhập lần đầu"
	htmlBody := `<p>Xin chào ` + html.EscapeString(toName) + `,</p>
<p>Tài khoản <strong>` + html.EscapeString(username) + `</strong> của bạn đã được đặt lại mật khẩu đăng nhập lần đầu.</p>
<p>Vui lòng đăng nhập bằng mật khẩu tạm thời do quản trị viên cung cấp; hệ thống sẽ yêu cầu bạn đổi mật khẩu ngay khi đăng nhập.</p>
<p>Nếu cần hỗ trợ, vui lòng liên hệ quản trị viên.</p>`

	return &domain.EmailMessage{
		Kind:     domain.EmailKindPasswordReset,
		From:     from,
		To:       []domain.EmailAddress{to},
		Subject:  subject,
		HTMLBody: htmlBody,
		TextBody: "Xin chào " + toName + ",\n\nTài khoản " + username + " của bạn đã được đặt lại mật khẩu đăng nhập lần đầu. Vui lòng đăng nhập bằng mật khẩu tạm thời do quản trị viên cung cấp; hệ thống sẽ yêu cầu bạn đổi mật khẩu ngay khi đăng nhập.\n\nNếu cần hỗ trợ, vui lòng liên hệ quản trị viên.",
	}, nil
}

// sendResetNotice delivers one notice and records it in the email history like
// every other app mail. Returns false when the notice could not be delivered
// or recorded — a missing history row is a broken pipeline, not a silent skip.
func (s *UserService) sendResetNotice(runCtx context.Context, user *domain.User) bool {
	if s.emailSender == nil || user.Email == nil {
		return false
	}
	msg, err := buildResetNoticeMessage(*user.Email, user.Fullname, user.Username, s.fromEmail)
	if err != nil {
		s.logger.Error("reset notice: build failed", "error", err, "user_id", user.ID)
		return false
	}

	ctx, cancel := context.WithTimeout(runCtx, resetNoticeSendTimeout)
	defer cancel()

	result, err := s.emailSender.Send(ctx, msg)
	if err != nil {
		s.logger.Error("reset notice: send failed", "error", err, "user_id", user.ID)
		return false
	}
	if s.emailPublisher != nil {
		if err := s.emailPublisher.PublishEmailSent(ctx, domain.NewEmailSentEvent(result, msg, nil)); err != nil {
			s.logger.Error("reset notice: record email failed", "error", err, "user_id", user.ID)
			return false
		}
	}
	return true
}
