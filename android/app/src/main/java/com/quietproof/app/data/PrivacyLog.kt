package com.quietproof.app.data

import com.quietproof.app.core.RanOn
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow

/** What ran where while the app was open, and exactly what left the phone (nothing, unless approved). Memory only. */
class PrivacyLog {
    data class Entry(val time: Long, val text: String, val ranOn: RanOn, val sent: String?)

    private val _entries = MutableStateFlow<List<Entry>>(emptyList())
    val entries: StateFlow<List<Entry>> = _entries

    fun add(text: String, ranOn: RanOn, sent: String? = null) {
        _entries.value = (listOf(Entry(System.currentTimeMillis(), text, ranOn, sent)) + _entries.value).take(100)
    }
}
