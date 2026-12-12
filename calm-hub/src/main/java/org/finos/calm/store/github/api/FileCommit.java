package org.finos.calm.store.github.api;

/**
 * One commit in the history of a file: the abbreviated SHA that GitHub mode uses as a version, its author, and its
 * author time as a UTC ISO-8601 string with milliseconds. The author is the GitHub login, or the git author name when
 * the commit has no GitHub account. Either can be {@code null}.
 */
public record FileCommit(String sha, String author, String dateTime) {
}
