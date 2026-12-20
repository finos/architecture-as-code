# CALM Pattern Creation Guide

## Critical Requirements

🚨 **ALWAYS call the pattern creation tool before creating any patterns**

## Overview

Patterns in CALM are JSON schemas that provide reusable, instantiable architecture templates. They define repeatable architectural solutions with configurable options that can be generated using the `calm generate` command.

## Pattern Structure

A CALM pattern is a JSON schema that:

- Extends the base CALM architecture schema
- Defines constrained node and relationship options using JSON schema constructs
- Provides optionality through `anyOf`, `oneOf`, and other schema features
- Can be instantiated to create concrete architectures

## Basic Pattern Schema

```json
{
    "$schema": "https://calm.finos.org/release/1.3/meta/calm.json",
    "$id": "https://your-domain.com/patterns/my-pattern.json",
    "title": "My Architecture Pattern",
    "type": "object",
    "properties": {
        "nodes": {
            "type": "array",
            "maxItems": 3,
            "prefixItems": [
                {
                    "$ref": "https://calm.finos.org/release/1.3/meta/core.json#/defs/node",
                    "type": "object",
                    "properties": {
                        "unique-id": {
                            "const": "frontend"
                        },
                        "name": {
                            "const": "Frontend Application"
                        },
                        "node-type": {
                            "const": "webclient"
                        }
                    }
                }
            ]
        },
        "relationships": {
            "type": "array",
            "minItems": 1,
            "maxItems": 2
        }
    },
    "required": ["nodes", "relationships"]
}
```

## Providing Options with anyOf/oneOf

Patterns use JSON schema constructs to provide choices and options:

### Node Options with anyOf

```json
{
    "properties": {
        "nodes": {
            "type": "array",
            "maxItems": 2,
            "prefixItems": [
                {
                    "anyOf": [
                        {
                            "$ref": "https://calm.finos.org/release/1.3/meta/core.json#/defs/node",
                            "type": "object",
                            "properties": {
                                "unique-id": { "const": "postgres-db" },
                                "name": { "const": "PostgreSQL Database" },
                                "node-type": { "const": "database" }
                            }
                        },
                        {
                            "$ref": "https://calm.finos.org/release/1.3/meta/core.json#/defs/node",
                            "type": "object",
                            "properties": {
                                "unique-id": { "const": "mysql-db" },
                                "name": { "const": "MySQL Database" },
                                "node-type": { "const": "database" }
                            }
                        }
                    ]
                }
            ]
        }
    }
}
```

### Relationship Options with Decision Points

```json
{
    "relationships": {
        "type": "array",
        "prefixItems": [
            {
                "$ref": "https://calm.finos.org/release/1.3/meta/core.json#/defs/relationship",
                "type": "object",
                "properties": {
                    "unique-id": { "const": "database-choice" },
                    "description": {
                        "const": "Which database does your application use?"
                    },
                    "relationship-type": {
                        "type": "object",
                        "properties": {
                            "options": {
                                "type": "array",
                                "prefixItems": [
                                    {
                                        "oneOf": [
                                            {
                                                "$ref": "https://calm.finos.org/release/1.3/meta/core.json#/defs/decision",
                                                "type": "object",
                                                "properties": {
                                                    "description": {
                                                        "const": "Use PostgreSQL"
                                                    },
                                                    "nodes": {
                                                        "const": ["postgres-db"]
                                                    },
                                                    "relationships": {
                                                        "const": [
                                                            "app-to-postgres"
                                                        ]
                                                    }
                                                }
                                            },
                                            {
                                                "$ref": "https://calm.finos.org/release/1.3/meta/core.json#/defs/decision",
                                                "type": "object",
                                                "properties": {
                                                    "description": {
                                                        "const": "Use MySQL"
                                                    },
                                                    "nodes": {
                                                        "const": ["mysql-db"]
                                                    },
                                                    "relationships": {
                                                        "const": [
                                                            "app-to-mysql"
                                                        ]
                                                    }
                                                }
                                            }
                                        ]
                                    }
                                ]
                            }
                        }
                    }
                }
            }
        ]
    }
}
```

### Optional Candidates with items

`prefixItems` fixes positions, and every entry it declares is built. Declare candidates an architecture *may* add — none of them required — under `items`, inside `oneOf` or `anyOf`:

```json
{
    "properties": {
        "nodes": {
            "type": "array",
            "prefixItems": [
                {
                    "$ref": "https://calm.finos.org/release/1.3/meta/core.json#/defs/node",
                    "properties": {
                        "unique-id": { "const": "api-gateway" },
                        "node-type": { "const": "service" },
                        "name": { "const": "API Gateway" },
                        "description": { "type": "string" }
                    },
                    "required": ["unique-id", "node-type", "name", "description"]
                }
            ],
            "items": {
                "oneOf": [
                    {
                        "$ref": "https://calm.finos.org/release/1.3/meta/core.json#/defs/node",
                        "properties": {
                            "unique-id": { "const": "redis-cache" },
                            "node-type": { "const": "database" },
                            "name": { "const": "Redis Cache" },
                            "description": { "type": "string" }
                        },
                        "required": ["unique-id", "node-type", "name", "description"]
                    },
                    {
                        "$ref": "https://calm.finos.org/release/1.3/meta/core.json#/defs/node",
                        "properties": {
                            "unique-id": { "const": "message-queue" },
                            "node-type": { "const": "service" },
                            "name": { "const": "Message Queue" },
                            "description": { "type": "string" }
                        },
                        "required": ["unique-id", "node-type", "name", "description"]
                    }
                ]
            },
            "minItems": 1,
            "maxItems": 3
        }
    }
}
```

Choose the site by obligation, not by how many candidates there are:

| The architecture must | Declare the candidates in |
|---|---|
| contain exactly one of them | a `prefixItems` entry holding `oneOf`/`anyOf` |
| be free to add any number of them, or none | `items` holding `oneOf`/`anyOf` |

Five rules apply to `items`:

- A node or relationship declared there must sit inside `oneOf` or `anyOf`. `items` applies one schema to every position after the entries, so a member declared directly would force every added element to be that same one.
- `maxItems` counts the whole array and the `prefixItems` entries fill it from the front. Leave room for the members, or none can ever be built.
- Two members may both be built, so they must not share a `unique-id`, and two nodes declared there must not share an interface id. Two alternatives of one `prefixItems` entry may share both, because only one of them is ever built.
- Offer the relationship of each candidate node in `relationships.items` too. Without one, `calm validate` warns that the candidate is not referenced by any relationship.
- `items` cannot limit how many times one member is used. Two positions may match the same member, and the architecture then holds one `unique-id` twice. `calm validate` reports that against the architecture, not against the pattern.

`calm generate` builds an `items` member only when a selected choice of a decision names it. Without one, it builds none of them.

Declare a decision itself as a plain entry in `relationships.prefixItems`, never under `items`. An architecture contains every relationship declared at a fixed position, so the decision is always asked. A decision declared under `items` can be left out, and an answer never gets to decline it. `calm validate` reports this.

## Complete Pattern Example

**Conference Signup Pattern (Based on Real Example):**

```json
{
    "$schema": "https://calm.finos.org/release/1.3/meta/calm.json",
    "$id": "https://patterns.company.com/conference-signup.pattern.json",
    "title": "Conference Signup Pattern",
    "description": "A reusable architecture pattern for conference signup systems with Kubernetes deployment",
    "type": "object",
    "properties": {
        "nodes": {
            "type": "array",
            "minItems": 4,
            "maxItems": 4,
            "prefixItems": [
                {
                    "$ref": "https://calm.finos.org/release/1.3/meta/core.json#/defs/node",
                    "type": "object",
                    "properties": {
                        "unique-id": {"const": "frontend"},
                        "name": {"const": "Web Frontend"},
                        "node-type": {"const": "webclient"},
                        "description": {"type": "string"},
                        "interfaces": {
                            "type": "array",
                            "minItems": 1,
                            "maxItems": 1,
                            "prefixItems": [
                                {
                                    "$ref": "https://calm.finos.org/release/1.3/meta/interface.json#/defs/interface-type",
                                    "properties": {
                                        "unique-id": {"const": "frontend-url"},
                                        "url": {"type": "string"}
                                    }
                                }
                            ]
                        }
                    },
                    "required": [
                        "description"
                    ]
                },
                {
                    "$ref": "https://calm.finos.org/release/1.3/meta/core.json#/defs/node",
                    "type": "object",
                    "properties": {
                        "unique-id": {"const": "api-service"},
                        "name": {"const": "Registration API"},
                        "node-type": {"const": "service"},
                        "description": {"type": "string"},
                        "interfaces": {
                            "type": "array",
                            "minItems": 2,
                            "maxItems": 2,
                            "prefixItems": [
                                {
                                    "$ref": "https://calm.finos.org/release/1.3/meta/interface.json#/defs/interface-type",
                                    "properties": {
                                        "unique-id": {"const": "api-image"},
                                        "image": {"type": "string"}
                                    },
                                    "required": ["image"]
                                },
                                {
                                    "$ref": "https://calm.finos.org/release/1.3/meta/interface.json#/defs/interface-type",
                                    "properties": {
                                        "unique-id": {"const": "api-port"},
                                        "port": { "type": "integer" }
                                    },
                                    "required": ["port"]
                                }
                            ]
                        }
                    },
                    "required": [
                        "description"
                    ]
                },
                {
                    "oneOf": [
                        {
                            "$ref": "https://calm.finos.org/release/1.3/meta/core.json#/defs/node",
                            "type": "object",
                            "properties": {
                                "unique-id": {"const": "postgres-registration-database"},
                                "name": {"const": "PostgreSQL Database"},
                                "node-type": {"const": "database"},
                                "description": {"const": "conference registration database using PostgreSQL"},
                                "interfaces": {
                                    "type": "array",
                                    "minItems": 2,
                                    "maxItems": 2,
                                    "prefixItems": [
                                        {
                                            "$ref": "https://calm.finos.org/release/1.3/meta/interface.json#/defs/interface-type",
                                            "properties": {
                                                "unique-id": {"const": "postgres-image"},
                                                "image": {"type": "string"}
                                            },
                                            "required": ["image"]
                                        },
                                        {
                                            "$ref": "https://calm.finos.org/release/1.3/meta/interface.json#/defs/interface-type",
                                            "properties": {
                                                "unique-id": {"const": "postgres-port"},
                                                "port": { "type": "integer" }
                                            },
                                            "required": ["port"]
                                        }
                                    ]
                                }
                            }
                        },
                        {
                            "$ref": "https://calm.finos.org/release/1.3/meta/core.json#/defs/node",
                            "type": "object",
                            "properties": {
                                "unique-id": {"const": "mysql-registration-database"},
                                "name": {"const": "MySQL Database"},
                                "node-type": {"const": "database"},
                                "description": {"const": "conference registration database using MySQL"},
                                "interfaces": {
                                    "type": "array",
                                    "minItems": 2,
                                    "maxItems": 2,
                                    "prefixItems": [
                                        {
                                            "$ref": "https://calm.finos.org/release/1.3/meta/interface.json#/defs/interface-type",
                                            "properties": {
                                                "unique-id": {"const": "mysql-image"},
                                                "image": {"type": "string"}
                                            },
                                            "required": ["image"]
                                        },
                                        {
                                            "$ref": "https://calm.finos.org/release/1.3/meta/interface.json#/defs/interface-type",
                                            "properties": {
                                                "unique-id": {"const": "mysql-port"},
                                                "port": { "type": "integer" }
                                            },
                                            "required": ["port"]
                                        }
                                    ]
                                }
                            }
                        }
                    ]
                },
                {
                    "$ref": "https://calm.finos.org/release/1.3/meta/core.json#/defs/node",
                    "type": "object",
                    "properties": {
                        "unique-id": {"const": "k8s-cluster"},
                        "name": {"const": "Kubernetes Cluster"},
                        "description": {"const": "cluster housing the conference sign up api and database services"},
                        "node-type": {"const": "system"}
                    }
                }
            ]
        },
        "relationships": {
            "type": "array",
            "minItems": 4,
            "maxItems": 4,
            "prefixItems": [
                {
                    "$ref": "https://calm.finos.org/release/1.3/meta/core.json#/defs/relationship",
                    "type": "object",
                    "properties": {
                        "unique-id": {"const": "database-choice"},
                        "description": {"const": "Which database technology should be used?"},"relationship-type": {
                            "type": "object",
                            "properties": {
                                "options": {
                                    "type": "array",
                                    "prefixItems": [
                                        {
                                            "oneOf": [
                                                {
                                                    "$ref": "https://calm.finos.org/release/1.3/meta/core.json#/defs/decision",
                                                    "type": "object",
                                                    "properties": {
                                                        "description": {"const": "Use PostgreSQL"},
                                                        "nodes": {"const": ["postgres-registration-database"]},
                                                        "relationships": {"const": ["api-service-to-postgres-database", "deployed-in-k8s-postgres"]}
                                                    }
                                                },
                                                {
                                                    "$ref": "https://calm.finos.org/release/1.3/meta/core.json#/defs/decision",
                                                    "type": "object",
                                                    "properties": {
                                                        "description": {"const": "Use MySQL"},
                                                        "nodes": {"const": ["mysql-registration-database"]},
                                                        "relationships": {"const": ["api-service-to-mysql-database", "deployed-in-k8s-mysql"]}
                                                    }
                                                }
                                            ]
                                        }
                                    ]
                                }
                            }
                        }
                    }
                },
                {
                    "$ref": "https://calm.finos.org/release/1.3/meta/core.json#/defs/relationship",
                    "type": "object",
                    "properties": {
                        "unique-id": {"const": "frontend-to-api"},
                        "description": {"const": "Frontend connects to API service using HTTPS"},
                        "protocol": {"const": "HTTPS"},
                        "relationship-type": {
                            "const": {
                                "connects": {
                                    "source": {"node": "frontend"},
                                    "destination": {"node": "api-service"}}
                            }
                        }
                    }
                },
                {
                    "oneOf": [
                        {
                            "$ref": "https://calm.finos.org/release/1.3/meta/core.json#/defs/relationship",
                            "type": "object",
                            "properties": {
                                "unique-id": {"const": "api-service-to-postgres-database"},
                                "description": {"const": "API service connects to the database using JDBC"},
                                "protocol": {"const": "JDBC"},
                                "relationship-type": {
                                    "const": {
                                        "connects": {
                                            "source": {"node": "api-service"},
                                            "destination": {"node": "postgres-registration-database"}
                                        }
                                    }
                                }
                            }
                        },
                        {
                            "$ref": "https://calm.finos.org/release/1.3/meta/core.json#/defs/relationship",
                            "type": "object",
                            "properties": {
                                "unique-id": {"const": "api-service-to-mysql-database"},
                                "description": {"const": "API service connects to the database using JDBC"},
                                "protocol": {"const": "JDBC"},
                                "relationship-type": {
                                    "const": {
                                        "connects": {
                                            "source": {"node": "api-service"},
                                            "destination": {"node": "mysql-registration-database"}
                                        }
                                    }
                                }
                            }
                        }
                    ]   
                },
                {
                    "oneOf": [
                        {
                            "$ref": "https://calm.finos.org/release/1.3/meta/core.json#/defs/relationship",
                            "properties": {
                                "unique-id": {"const": "deployed-in-k8s-postgres"},
                                "description": {"const": "k8s with postgres database"},
                                "relationship-type": {
                                    "const": {
                                        "deployed-in": {
                                            "container": "k8s-cluster",
                                            "nodes": [
                                                "api-service",
                                                "postgres-registration-database"
                                            ]
                                        }
                                    }
                                }
                            }
                        },
                        {
                            "$ref": "https://calm.finos.org/release/1.3/meta/core.json#/defs/relationship",
                            "properties": {
                                "unique-id": {"const": "deployed-in-k8s-mysql"},
                                "description": {"const": "k8s with mysql database"},
                                "relationship-type": {
                                    "const": {
                                        "deployed-in": {
                                            "container": "k8s-cluster",
                                            "nodes": [
                                                "api-service",
                                                "mysql-registration-database"
                                            ]
                                        }
                                    }
                                }
                            }
                        }  
                    ]
                }
            ]
        },
        "metadata": {
            "type": "array",
            "minItems": 1,
            "maxItems": 1,
            "prefixItems": [
                {
                    "type": "object",
                    "properties": {
                        "kubernetes": {
                            "type": "object",
                            "properties": {
                                "namespace": { "const": "conference" }
                            },
                            "required": [
                                "namespace"
                            ]
                        }
                    },
                    "required": [
                        "kubernetes"
                    ]
                }
            ]
        }
    },
    "required": [
        "nodes",
        "relationships",
        "metadata"
    ]
}
```

## Key Pattern Features

Based on real CALM patterns, patterns should include:

### Understanding const vs User-Fillable Fields

🚨 **CRITICAL**: Know when to use `const` vs when to leave fields open:

- **Use `const`** for **structural identifiers** that define the pattern:
  - `unique-id` - identifies specific nodes/relationships in the pattern
  - `node-type` - defines what kind of component (service, database, etc.)
  - `relationship-type` - defines the connection structure
  - `name` - fixed component names that define the pattern

- **DO NOT use `const`** for **user-fillable fields**:
  - `description` - users should provide their own descriptions
  - Custom fields from Standards (costCenter, owner, dataClassification, etc.)
  - Any field where users need to provide their own values

**Wrong - using const for description:**
```json
{
    "properties": {
        "unique-id": { "const": "api-service" },
        "description": { "const": "{{ PLACEHOLDER }}" }  // ❌ WRONG
    }
}
```

**Correct - only const for identifiers:**
```json
{
    "properties": {
        "unique-id": { "const": "api-service" },
        "description": { "type": "string" }  // ✅ User fills this in
    },
    "required": ["description"]  // Enforce it's provided
}
```

### Complete Node Definitions

- **Interfaces**: Define specific interface types (interface-definition, interface-type)
- **Constraints**: Use `const` for structural identifiers, `anyOf` or `oneOf` for choices
- **Array constraints**: Use `minItems`, `maxItems`, and `prefixItems`

### Detailed Relationships

- **Protocol specification**: In 1.0–1.3, include a `protocol` property with values like "HTTPS", "JDBC", "mTLS". In 1.4+, constrain the `protocol` of an interface
- **Relationship types**: Use `connects` and `deployed-in` appropriately
- **Required fields**: Always include `"required": ["description"]`

### Metadata Constraints

- **Structured metadata**: Define specific metadata schema constraints
- **Deployment information**: Include environment-specific details (e.g., Kubernetes namespace)

### Optional: Controls

Patterns can include security controls on relationships:

```json
"controls": {
    "$ref": "https://calm.finos.org/release/1.3/meta/control.json#/defs/controls",
    "properties": {
        "security": {
            "type": "object",
            "properties": {
                "description": {
                    "const": "Security controls for this connection"
                },
                "requirements": {
                    "type": "array",
                    "minItems": 1,
                    "maxItems": 1,
                    "prefixItems": [
                        {
                            "$ref": "https://calm.finos.org/release/1.3/meta/control.json#/defs/control-detail",
                            "properties": {
                                "requirement-url": {
                                    "const": "https://schemas.company.com/security/connection-security.json"
                                },
                                "config-url": {
                                    "const": "https://configs.company.com/security/https-config.json"
                                }
                            }
                        }
                    ]
                }
            }
        }
    }
}
```

### Optional: Flows

Patterns can also constrain business flows (though not shown in the basic examples).

## Important Schema Details

### Interface References

Always use specific interface schema references:

- `interface-definition` is a formal interface definition that references an external schema for standardization and validation.
- `interface-type` is a simple, inline interface allowing any properties for quick documentation and basic connectivity.

### Relationship Types

- `connects`: For service-to-service communications
- `deployed-in`: For deployment relationships (container/nodes structure)

### Array Handling

- Use `prefixItems` to define specific array positions
- Use `items` with `oneOf`/`anyOf` for candidates an architecture may add, none of them required
- Use `minItems`/`maxItems` to constrain array sizes, leaving room for any `items` members
- Each array item should reference base schema + add constraints

## Using Patterns with calm generate

Patterns are instantiated using the `calm generate` command:

```bash
# Generate architecture from pattern
calm generate --pattern https://patterns.company.com/conference-signup.pattern.json

# Generate with specific options
calm generate --pattern conference-signup --output my-architecture.json
```

The CLI will prompt for choices when encountering `anyOf`/`oneOf` options, or you can provide a configuration file.

## JSON Schema Constructs Reference

### Constraint Properties

- `const` - Fixed values that cannot be changed
- `enum` - List of allowed values
- `minItems`/`maxItems` - Array size constraints
- `prefixItems` - Define specific array positions, each one always built
- `items` - Constrain every position after the entries, each member optional

### Option Constructs

- `anyOf` - One or more options can be true
- `oneOf` - Exactly one option must be true
- `allOf` - All conditions must be true

### Schema References

- `$ref` - Reference base CALM schema definitions
- Always reference `https://calm.finos.org/release/1.3/meta/core.json#/defs/node` for nodes
- Always reference `https://calm.finos.org/release/1.3/meta/core.json#/defs/relationship` for relationships
- Reference specific interface schemas from `https://calm.finos.org/release/1.3/meta/interface.json#/defs/`

## Validation Rules

1. Pattern must be a valid JSON schema extending CALM architecture schema
2. Must reference base CALM schema: `"$schema": "https://calm.finos.org/release/1.3/meta/calm.json"`
3. Node definitions must use `$ref` to core node schema
4. Relationship definitions must use `$ref` to core relationship schema
5. Use `const` for fixed values, `anyOf`/`oneOf` for options
6. A node or relationship declared under `items` must sit inside `oneOf` or `anyOf`
7. `maxItems` must leave room for an `items` member beyond the `prefixItems` entries
8. Declare a decision in `relationships.prefixItems`, never under `items`
9. Declare `oneOf` or `anyOf` in a `prefixItems` entry or an `items` block, never both
10. All constraint properties must be valid JSON schema constructs
11. Pattern should be testable with `calm validate -p <pattern-file>`

## Best Practices

- Create patterns for commonly repeated architecture components
- Use meaningful constraint names and descriptions
- Provide clear choices in `anyOf`/`oneOf` constructs
- Put candidates in `prefixItems` when exactly one is required, and in `items` when any number may be added
- Use `const` values for fixed architectural decisions
- Reference external schemas for complex interface definitions
- Test patterns thoroughly before publishing
- Version patterns using semantic versioning in `$id`
- Document pattern usage and options clearly
- Consider composability when designing pattern choices

## Pattern Testing

Test patterns before publishing:

```bash
# Validate pattern schema
calm validate -p my-pattern.json

# Generate test architecture from pattern
calm generate -p my-pattern.json -o test-arch.json

# Validate architecture against pattern
calm validate -p my-pattern.json -a test-arch.json
```

> **Note:** See **calm-cli-instructions.md** for complete CLI usage, validation modes, and options.
