package user

import (
	"context"
	"errors"
	"os"
	"log/slog"
	"strings"
	"sync"
	"testing"

	"api-server/internal/domain"
)

// fakeResetBulkRepo implements only the three repository methods the bulk
// first-time password reset touches; the embedded interface panics on
// anything else, which is itself the assertion.
type fakeResetBulkRepo struct {
	domain.UserRepository

	mu      sync.Mutex
	users   []*domain.User
	updates int
	failIDs map[uint]bool
}

func (r *fakeResetBulkRepo) CountUsersWithNullLastLogin(_ context.Context) (int64, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	return int64(len(r.users)), nil
}

func (r *fakeResetBulkRepo) FindUsersWithNullLastLogin(_ context.Context, limit, offset int) ([]*domain.User, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	if offset >= len(r.users) {
		return nil, nil
	}
	end := offset + limit
	if end > len(r.users) {
		end = len(r.users)
	}
	return r.users[offset:end], nil
}

func (r *fakeResetBulkRepo) Update(_ context.Context, user *domain.User) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.failIDs[user.ID] {
		return errors.New("update failed")
	}
	r.updates++
	return nil
}

type fakeNoticeSender struct {
	mu       sync.Mutex
	messages []*domain.EmailMessage
	fail     bool
}

func (s *fakeNoticeSender) Send(_ context.Context, msg *domain.EmailMessage) (*domain.EmailDeliveryResult, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.fail {
		return nil, errors.New("delivery failed")
	}
	s.messages = append(s.messages, msg)
	return &domain.EmailDeliveryResult{MessageID: "msg-1", Provider: "fake"}, nil
}

type fakeNoticePublisher struct {
	mu     sync.Mutex
	events int
}

func (p *fakeNoticePublisher) PublishEmailSent(_ context.Context, _ *domain.EmailSentEvent) error {
	p.mu.Lock()
	defer p.mu.Unlock()
	p.events++
	return nil
}

func newResetBulkService(repo *fakeResetBulkRepo, sender domain.EmailDeliveryPort, publisher domain.EmailEventPublisher) *UserService {
	svc := NewUserService(repo, nil, nil, "test-secret", "test-salt", nil)
	svc.logger = slog.New(slog.NewTextHandler(os.Stderr, nil))
	svc.SetEmailNotifier(sender, publisher, "noreply@test.example")
	return svc
}

func TestResetFirstTimeLoginPasswordsNotifiesUsersAndReportsCounters(t *testing.T) {
	withEmail := "user1@example.com"
	alsoWithEmail := "user3@example.com"
	repo := &fakeResetBulkRepo{users: []*domain.User{
		{ID: 1, Username: "user1", Fullname: "User One", Email: &withEmail},
		{ID: 2, Username: "user2", Fullname: "User Two"},
		{ID: 3, Username: "user3", Fullname: "User Three", Email: &alsoWithEmail},
	}}
	sender := &fakeNoticeSender{fail: false}
	publisher := &fakeNoticePublisher{}
	svc := newResetBulkService(repo, sender, publisher)

	var progressCalls [][2]int
	result, err := svc.ResetFirstTimeLoginPasswords(context.Background(), "Vfic@1234", func(processed, total int) {
		progressCalls = append(progressCalls, [2]int{processed, total})
	})
	if err != nil {
		t.Fatalf("ResetFirstTimeLoginPasswords: %v", err)
	}

	if result.Total != 3 {
		t.Errorf("Total = %d, want 3", result.Total)
	}
	if result.Emailed != 2 {
		t.Errorf("Emailed = %d, want 2", result.Emailed)
	}
	if result.SkippedNoEmail != 1 {
		t.Errorf("SkippedNoEmail = %d, want 1", result.SkippedNoEmail)
	}
	if result.Failed != 0 {
		t.Errorf("Failed = %d, want 0", result.Failed)
	}
	if len(progressCalls) == 0 {
		t.Fatal("progress callback never called")
	}
	last := progressCalls[len(progressCalls)-1]
	if last != [2]int{3, 3} {
		t.Errorf("last progress = %v, want [3 3]", last)
	}

	if len(sender.messages) != 2 {
		t.Fatalf("sent %d notices, want 2", len(sender.messages))
	}
	msg := sender.messages[0]
	if len(msg.To) != 1 || msg.To[0].Address != withEmail {
		t.Errorf("notice recipient = %+v, want %s", msg.To, withEmail)
	}
	if msg.Subject != "Đặt lại mật khẩu đăng nhập lần đầu" {
		t.Errorf("subject = %q", msg.Subject)
	}
	if !strings.Contains(msg.HTMLBody, "user1") {
		t.Errorf("notice body missing username: %s", msg.HTMLBody)
	}
	if strings.Contains(msg.HTMLBody, "Vfic@1234") || strings.Contains(msg.TextBody, "Vfic@1234") {
		t.Error("notice must not contain the password")
	}
	if publisher.events != 2 {
		t.Errorf("published %d history events, want 2", publisher.events)
	}
}

func TestResetFirstTimeLoginPasswordsCountsNoticeFailure(t *testing.T) {
	email := "user1@example.com"
	repo := &fakeResetBulkRepo{users: []*domain.User{
		{ID: 1, Username: "user1", Fullname: "User One", Email: &email},
		{ID: 2, Username: "user2", Fullname: "User Two"},
	}, failIDs: map[uint]bool{2: true}}
	sender := &fakeNoticeSender{fail: true}
	svc := newResetBulkService(repo, sender, &fakeNoticePublisher{})

	result, err := svc.ResetFirstTimeLoginPasswords(context.Background(), "Vfic@1234", nil)
	if err != nil {
		t.Fatalf("ResetFirstTimeLoginPasswords: %v", err)
	}

	if result.Total != 1 {
		t.Errorf("Total = %d, want 1 (user2 update failed)", result.Total)
	}
	if result.Failed != 2 {
		t.Errorf("Failed = %d, want 2 (update failure + undelivered notice)", result.Failed)
	}
	if result.Emailed != 0 || result.SkippedNoEmail != 0 {
		t.Errorf("Emailed = %d, SkippedNoEmail = %d, want 0/0", result.Emailed, result.SkippedNoEmail)
	}
}
