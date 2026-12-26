---
id: relationships
title: Relationships
sidebar_label: Relationships
---

# Relationships

## Connect two nodes

Drag from a connection point on one node to a connection point on another. To move an end of a line, drag it to another connection point.

## Relationship types

A new line is a `connects` [relationship](../core-concepts/relationships.md). Select the line to change it to `interacts`.

For `deployed-in` and `composed-of`, see [Containers](nodes-and-containers.md#containers).

## Properties

| Field | Notes |
| --- | --- |
| Relationship Type | `connects` or `interacts` |
| Protocol | The list comes from the CALM release in `$schema`. CALM 1.4 has no protocol on a relationship: put it on an interface, or in the description of an `interacts` relationship. |
| Description | Free text |

## Appearance

| Field | Choices |
| --- | --- |
| Direction | Source to target, target to source, bidirectional, no arrows |
| Line Style | Solid, dashed, dotted |
| Routing | Curve, elbow, straight |

A line cannot be bidirectional when the opposite relationship has its own line.
