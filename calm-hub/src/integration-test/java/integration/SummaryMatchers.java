package integration;

import org.hamcrest.Matcher;
import org.hamcrest.Matchers;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;

/** Matches a resource list entry by its own fields, and checks the write stamps that Hub adds to it (#3912). */
public final class SummaryMatchers {

    private static final String NO_AUTH_PRINCIPAL = "no-auth";

    private SummaryMatchers() {
    }

    @SuppressWarnings({"unchecked", "rawtypes"})
    public static Matcher<Object> stampedSummary(Map<String, Object> expected) {
        List<Matcher<? super Object>> matchers = new ArrayList<>();
        expected.forEach((key, value) -> matchers.add((Matcher) Matchers.hasEntry(key, value)));
        matchers.add((Matcher) Matchers.hasEntry("createdBy", NO_AUTH_PRINCIPAL));
        matchers.add((Matcher) Matchers.hasKey("creationDateTime"));
        return Matchers.allOf(matchers);
    }
}
