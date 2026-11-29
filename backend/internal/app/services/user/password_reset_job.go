package user

import (
	"api-server/internal/pkg/clock"
	"context"
	"errors"
	"fmt"
	"sync"
	"time"

	"api-server/internal/app/dto"
	infraServices "api-server/internal/app/services/infrastructure"
	"api-server/internal/infra/observability"
	auditctx "api-server/internal/pkg/context"
)

var (
	ErrJobAlreadyRunning = errors.New("job đang chạy, vui lòng thử lại sau")
	ErrJobNotFound       = errors.New("không tìm thấy job")
)

const (
	passwordResetJobKey = "password_reset_job"
	jobResultTTL        = 15 * time.Minute
)

type PasswordResetJob struct {
	mu        sync.RWMutex
	status    dto.JobStatus
	result    *dto.ResetFirstTimeLoginPasswordResponse
	startedAt time.Time
	// Progress snapshot while running, so the status endpoint can report
	// tiến độ before the final result exists.
	processed int
	total     int
}

type PasswordResetJobManager struct {
	job         *PasswordResetJob
	userService *UserService
	cache       *infraServices.CacheService
}

func NewPasswordResetJobManager(userService *UserService, cache *infraServices.CacheService) *PasswordResetJobManager {
	return &PasswordResetJobManager{
		userService: userService,
		cache:       cache,
		job: &PasswordResetJob{
			status: dto.JobStatusCompleted, // Start as completed with nil result (no job run yet)
		},
	}
}

// StartJob starts the password reset job in background
// Returns error if a job is already running
func (m *PasswordResetJobManager) StartJob(ctx context.Context) error {
	m.job.mu.Lock()
	defer m.job.mu.Unlock()

	// Check if job is already running (in-memory)
	if m.job.status == dto.JobStatusProcessing {
		return ErrJobAlreadyRunning
	}

	// Reset job state
	m.job.status = dto.JobStatusProcessing
	m.job.result = nil
	m.job.startedAt = clock.Now()
	m.job.processed = 0
	m.job.total = 0

	// Store processing status in Redis
	if err := m.storeJobStatus(ctx, dto.JobStatusProcessing, nil, 0, 0); err != nil {
		observability.GetLogger().Error("Failed to store job status in Redis", "error", err)
	}

	// Start job in background. The initiating admin rides along in the context:
	// notice emails are recorded in the email history under their name, and
	// the history writer needs a real user id for its sender foreign key.
	runCtx := context.Background()
	if uid := auditctx.GetUserID(ctx); uid != nil && *uid > 0 {
		runCtx = auditctx.WithUserID(runCtx, *uid)
	}
	go m.runJob(runCtx)

	return nil
}

// GetStatus returns the current job status
func (m *PasswordResetJobManager) GetStatus() dto.JobStatus {
	// First try to load from Redis
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancel()

	if state, err := m.loadJobStatus(ctx); err == nil && state.status != "" {
		return state.status
	}

	// Fallback to in-memory status
	m.job.mu.RLock()
	defer m.job.mu.RUnlock()
	return m.job.status
}

// GetResult returns the job result (nil if still processing or not found)
func (m *PasswordResetJobManager) GetResult() *dto.ResetFirstTimeLoginPasswordResponse {
	// First try to load from Redis
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancel()

	if state, err := m.loadJobStatus(ctx); err == nil && state.result != nil {
		return state.result
	}

	// Fallback to in-memory result
	m.job.mu.RLock()
	defer m.job.mu.RUnlock()
	return m.job.result
}

// GetProgress returns how many qualifying users the running job has processed
// out of the counted total.
func (m *PasswordResetJobManager) GetProgress() (processed, target int) {
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancel()

	if state, err := m.loadJobStatus(ctx); err == nil && state.status == dto.JobStatusProcessing {
		return state.processed, state.target
	}

	m.job.mu.RLock()
	defer m.job.mu.RUnlock()
	return m.job.processed, m.job.total
}

// JobExists checks if a job result exists in Redis or in memory
func (m *PasswordResetJobManager) JobExists() bool {
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancel()

	exists, _ := m.cache.Exists(ctx, passwordResetJobKey)
	if exists {
		return true
	}

	// Check in-memory if job has a result
	m.job.mu.RLock()
	defer m.job.mu.RUnlock()
	return m.job.result != nil
}

// jobState is the full job snapshot shared by the Redis payload and the
// in-memory fallback.
type jobState struct {
	status    dto.JobStatus
	result    *dto.ResetFirstTimeLoginPasswordResponse
	processed int
	target    int
}

// storeJobStatus stores the job status, progress and result in Redis
func (m *PasswordResetJobManager) storeJobStatus(ctx context.Context, status dto.JobStatus, result *dto.ResetFirstTimeLoginPasswordResponse, processed, target int) error {
	jobData := map[string]interface{}{
		"status":    status,
		"processed": processed,
		"target":    target,
	}

	if result != nil {
		jobData["total"] = result.Total
		jobData["usernames"] = result.Usernames
		jobData["emailed"] = result.Emailed
		jobData["skipped_no_email"] = result.SkippedNoEmail
		jobData["failed"] = result.Failed
	}

	return m.cache.Set(ctx, passwordResetJobKey, jobData, jobResultTTL)
}

// loadJobStatus loads the job snapshot from Redis
func (m *PasswordResetJobManager) loadJobStatus(ctx context.Context) (*jobState, error) {
	var jobData struct {
		Status         dto.JobStatus `json:"status"`
		Processed      int           `json:"processed"`
		Target         int           `json:"target"`
		Total          int           `json:"total"`
		Usernames      []string      `json:"usernames"`
		Emailed        int           `json:"emailed"`
		SkippedNoEmail int           `json:"skipped_no_email"`
		Failed         int           `json:"failed"`
	}

	err := m.cache.Get(ctx, passwordResetJobKey, &jobData)
	if err != nil {
		return nil, fmt.Errorf("job not found in cache")
	}

	state := &jobState{
		status:    jobData.Status,
		processed: jobData.Processed,
		target:    jobData.Target,
	}
	if jobData.Status == dto.JobStatusCompleted {
		state.result = &dto.ResetFirstTimeLoginPasswordResponse{
			Total:          jobData.Total,
			Usernames:      jobData.Usernames,
			Emailed:        jobData.Emailed,
			SkippedNoEmail: jobData.SkippedNoEmail,
			Failed:         jobData.Failed,
		}
	}

	return state, nil
}

// runJob executes the password reset operation
func (m *PasswordResetJobManager) runJob(ctx context.Context) {
	logger := observability.GetLogger()
	logger.Info("Starting password reset job for first-time users")

	defaultPassword := "Vfic@1234"

	// Progress callback: refresh the in-memory snapshot and Redis after every
	// page so the status endpoint reports tiến độ mid-run.
	progress := func(processed, total int) {
		m.job.mu.Lock()
		m.job.processed = processed
		m.job.total = total
		m.job.mu.Unlock()
		if err := m.storeJobStatus(context.Background(), dto.JobStatusProcessing, nil, processed, total); err != nil {
			logger.Error("Failed to store job progress in Redis", "error", err)
		}
	}

	result, err := m.userService.ResetFirstTimeLoginPasswords(ctx, defaultPassword, progress)
	if err != nil {
		logger.Error("Password reset job failed", "error", err)
		// Mark as completed with empty result on error
		m.job.mu.Lock()
		m.job.status = dto.JobStatusCompleted
		m.job.result = &dto.ResetFirstTimeLoginPasswordResponse{
			Total:     0,
			Usernames: []string{},
		}
		m.job.mu.Unlock()

		// Store error result in Redis
		if storeErr := m.storeJobStatus(context.Background(), dto.JobStatusCompleted, m.job.result, m.job.processed, m.job.total); storeErr != nil {
			logger.Error("Failed to store job error result in Redis", "error", storeErr)
		}
		return
	}

	logger.Info("Password reset job completed",
		"total", result.Total, "emailed", result.Emailed,
		"skipped_no_email", result.SkippedNoEmail, "failed", result.Failed)

	// Mark as completed with result
	m.job.mu.Lock()
	m.job.status = dto.JobStatusCompleted
	m.job.result = result
	processed, total := m.job.processed, m.job.total
	m.job.mu.Unlock()

	// Store success result in Redis
	if storeErr := m.storeJobStatus(context.Background(), dto.JobStatusCompleted, result, processed, total); storeErr != nil {
		logger.Error("Failed to store job result in Redis", "error", storeErr)
	}
}
