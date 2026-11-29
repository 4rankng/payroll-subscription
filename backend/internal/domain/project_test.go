package domain

import (
	"testing"

	"github.com/stretchr/testify/assert"
)

func TestProject_ValidateName(t *testing.T) {
	p := &Project{}

	// Test valid name
	p.Name = "Test Project"
	err := p.ValidateName()
	assert.NoError(t, err)

	// Test empty name
	p.Name = ""
	err = p.ValidateName()
	assert.Error(t, err)
}

func TestProject_IsValid(t *testing.T) {
	// Test valid project
	p := &Project{
		Name: "Test Project",
	}
	err := p.IsValid()
	assert.NoError(t, err)

	// Test invalid name
	p2 := &Project{
		Name: "",
	}
	err = p2.IsValid()
	assert.Error(t, err)
}

func TestProject_GetAuditEntityType(t *testing.T) {
	p := Project{}
	entityType := p.GetAuditEntityType()
	assert.Equal(t, "project", entityType)
}

func TestProject_GetAuditEntityID(t *testing.T) {
	p := Project{ID: 789}
	entityID := p.GetAuditEntityID()
	assert.Equal(t, uint(789), entityID)
}
