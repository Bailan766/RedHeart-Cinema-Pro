package com.redheart.cinemapro;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

import java.util.Arrays;
import java.util.Collections;
import java.util.List;

public final class ApiClientRecallTest {
    @Test
    public void parseCsvParamTrimsDeduplicatesAndCaps() {
        List<String> parsed = ApiClient.parseCsvParam(" 科幻 , 动作,科幻, , 悬疑 , 喜剧 ", 3);
        assertEquals(Arrays.asList("科幻", "动作", "悬疑"), parsed);
    }

    @Test
    public void parseCsvParamHandlesNullAndEmpty() {
        assertTrue(ApiClient.parseCsvParam(null, 3).isEmpty());
        assertTrue(ApiClient.parseCsvParam("  , , ", 3).isEmpty());
    }

    @Test
    public void parseIntCsvParamFiltersNonPositiveOrBuiltInAndCaps() {
        List<Integer> parsed = ApiClient.parseIntCsvParam("1, 2, 15, bad, 15, 22, 30", 2);
        assertEquals(Arrays.asList(15, 22), parsed);
        assertEquals(Collections.emptyList(), ApiClient.parseIntCsvParam("0,-5,abc", 2));
    }
}
