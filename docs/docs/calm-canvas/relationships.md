---
id: relationships
title: Relationships
sidebar_label: Relationships
---

# Relationships

## Connect two nodes

Drag from a connection point on one node to a connection point on another. To move an end of a line, drag it to another connection point.

A line goes the way you drag it. A line with no saved points takes the two that face each other, and follows its nodes. The canvas saves points only when you choose others.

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
| Direction | Source to target, target to source, no arrows |
| Line Style | Solid, dashed, dotted |
| Routing | Curve, elbow, straight |
