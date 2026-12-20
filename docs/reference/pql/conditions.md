---
title: Conditions and literals
description: PQL comparisons, membership, text patterns, list elements, numeric and date literals, precedence and null behavior.
---

A condition tests a column or an aggregate against a literal. Use it as the target of `PREDICT`, in either form of `WHERE` or in `ASSUMING`. Its [position](./syntax.md#three-places-to-filter) determines what gets filtered.

```sql
PREDICT COUNT(orders.*, 0, 30) > 0
FOR EACH customers.id
WHERE customers.active = TRUE
  AND (customers.country IN ('CA', 'US') OR customers.tags CONTAINS 'priority')
```

The target tests whether a customer orders. The filter selects active customers who live in Canada or the US, or who have the priority tag. An inactive customer never qualifies, even with the tag.

## Operators

Put the column or aggregate on the left. Put a literal or a set of literals on the right. PQL does not compare two columns.

| Operator | Meaning | Example |
| --- | --- | --- |
| `=`, `!=` | Equal, unequal | `orders.status != 'cancelled'` |
| `IS`, `IS NOT` | Equality and inequality, including explicit null tests | `orders.amount IS NOT NULL` |
| `<`, `<=`, `>`, `>=` | Order comparable scalars | `orders.amount >= 25.50` |
| `IN`, `NOT IN` | Scalar belongs or does not belong to a nonempty set | `customers.country NOT IN ('CA', 'US')` |
| `CONTAINS`, `NOT CONTAINS` | Substring of text or element of a list | `customers.tags CONTAINS 'sale'` |
| `STARTS WITH`, `ENDS WITH` | Text prefix or suffix | `products.name ENDS WITH 'bag'` |
| `LIKE`, `NOT LIKE` | Restricted [text pattern](#text-patterns) | `products.name LIKE '%bag%'` |
| `NOT`, `AND`, `OR` | Negate a test, require both, accept either | `NOT (customers.active = FALSE)` |

`NOT` binds more tightly than `AND`, which binds more tightly than `OR`. Use parentheses to change or clarify the grouping. To negate a prefix test, write `NOT (products.name STARTS WITH 'red')`.

- Boolean values support equality, inequality and membership. Ordering a category or an ID can produce a warning.
- For `IN` and `NOT IN`, supply compatible non-null literals. A single value can stand alone, as in `customers.country IN 'CA'`. Prefer `IN` over the deprecated spelling `IS IN`.
- To test a list, use `CONTAINS` with one matching element or check for null. A tag of `'wholesale'` does not match the list element `'sale'`. On a string, the substring `'sale'` does match `'wholesale'`.

## Text patterns

Text matching is case-sensitive. PQL recognizes three `LIKE` shapes.

| Pattern | Equivalent expression on `products.name` |
| --- | --- |
| `LIKE 'red%'` | `STARTS WITH 'red'` |
| `LIKE '%bag'` | `ENDS WITH 'bag'` |
| `LIKE '%red%'` | `CONTAINS 'red'` |

`NOT LIKE` requires a percent sign at both ends. For exact matches use `=`. The compiler checks the ends of the pattern and removes every `%` before matching. An internal `%` cannot stand for arbitrary characters. An underscore is literal. To search for a literal percent sign, use `CONTAINS '%'`.

```sql
PREDICT products.price
FOR EACH products.id
WHERE products.name LIKE 'Red%' AND products.name NOT LIKE '%sample%'
```

## Literal types

Choose a literal that matches the column’s physical type or the result type of the aggregate.

| Type | Examples | Rules |
| --- | --- | --- |
| Boolean | `TRUE`, `false` | Unquoted and case-insensitive |
| Integer | `0`, `-2`, `0042` | Base ten. Integer values for `Int64` must fit a signed 64-bit integer. |
| Decimal | `12.50`, `-0.5`, `1e3`, `2.5E-2` | Finite values only. Use digits on both sides of a decimal point. Decimal comparisons with an integer column are allowed. |
| String | `'CA'`, `"red bag"`, `'shopper\'s'` | Single or double quotes. Use backslash escapes for the enclosing quote, backslash, control characters and Unicode escapes such as `\u00e9`. |
| UTC timestamp | `2025-02-01`, `2025-02-01 13:45:00` | Unquoted. Omit the time for midnight UTC. |
| Null | `NULL` | Test with `IS NULL` or `IS NOT NULL`. |

For list membership with `CONTAINS`, use a string for `ListUtf8`, an integer for `ListInt64` or a Boolean for `ListBoolean`.

### Dates and times

```sql
PREDICT orders.amount FOR EACH orders.id
WHERE orders.created_at >= 2025-01-01
  AND orders.created_at < 2025-02-01 00:00:00
```

Use a four-digit year first. Separate the date and time with a space. The value must be a valid calendar date in the range of a UTC nanosecond timestamp. Omit the `T`, timezone suffix and fractional seconds used by some other timestamp formats. Quoting the date makes it a string.

PQL also accepts `/` and `.` as date separators. Use the same separator throughout a date. When the first part has at least four digits or is greater than 31, it is the year. Otherwise, values from 13 to 31 are days and values from 1 to 12 are months. Thus `1/2/2025` means January 2 and `31/1/2025` means January 31. A one- or two-digit year falls in the range from 50 years before the compiler’s current year to 49 years after it. Use four digits for repeatable results.

## Nulls and missing labels

`IS NULL` and `= NULL` are null tests. `IS NOT NULL` and `!= NULL` test for a known value. A null list and an empty list are different. Only the null list passes `IS NULL`.

For other comparisons, the treatment of an unknown result depends on where you put the test.

| Test when `orders.amount` is null | As a prediction target | As a filter |
| --- | --- | --- |
| `orders.amount IS NULL` | True | Keep |
| `orders.amount > 0` | Unknown | Drop |
| `orders.amount != 0` | Unknown | Drop |
| `NOT (orders.amount = 0)` | Unknown | Keep |

A **target** preserves unknown results. `NOT` leaves an unknown answer unknown. `FALSE AND` an unknown value is false, and `TRUE OR` an unknown value is true. A final unknown answer is a missing training label.

A **filter** treats each unknown test as false before applying `NOT`, `AND` or `OR`. That is why the last two rows differ. To reject missing amounts explicitly, add `orders.amount IS NOT NULL`.
