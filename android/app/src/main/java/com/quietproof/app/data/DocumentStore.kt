package com.quietproof.app.data

import android.content.Context
import com.quietproof.app.core.DocumentKind
import com.quietproof.app.core.EvidenceLevel
import com.quietproof.app.core.RanOn
import com.quietproof.app.core.ReadDocument
import com.quietproof.app.core.ReadStatus
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.long
import kotlinx.serialization.json.put
import java.io.File

/**
 * Documents read on this phone, kept only in the app's private storage (backups are turned off in the manifest).
 * Nothing here is synced or uploaded.
 */
class DocumentStore(context: Context) {
    private val folder = File(context.filesDir, "quietproof").apply { mkdirs() }
    private val index = File(folder, "documents.json")
    private val _documents = MutableStateFlow(load())
    val documents: StateFlow<List<ReadDocument>> = _documents

    private fun load(): List<ReadDocument> = try {
        if (!index.exists()) emptyList() else Json.parseToJsonElement(index.readText()).jsonArray.mapNotNull { fromJson(it.jsonObject) }
    } catch (e: Exception) { emptyList() }

    private fun save(list: List<ReadDocument>) {
        val tmp = File(folder, "documents.json.tmp")
        tmp.writeText(JsonArray(list.map(::toJson)).toString())
        if (!tmp.renameTo(index)) { index.delete(); tmp.renameTo(index) }
    }

    @Synchronized fun add(doc: ReadDocument) { val next = listOf(doc) + _documents.value; save(next); _documents.value = next }
    @Synchronized fun update(doc: ReadDocument) { val next = _documents.value.map { if (it.id == doc.id) doc else it }; save(next); _documents.value = next }
    @Synchronized fun remove(doc: ReadDocument) {
        doc.photoFile?.let { File(folder, it).delete() }
        val next = _documents.value.filter { it.id != doc.id }; save(next); _documents.value = next
    }
    @Synchronized fun removeAll() {
        _documents.value.forEach { d -> d.photoFile?.let { File(folder, it).delete() } }
        save(emptyList()); _documents.value = emptyList()
    }

    /** Keeps a small copy of the photo (already re-encoded by PhotoShrinker, so no location or camera details). */
    fun savePhoto(jpeg: ByteArray): String? = try {
        val name = java.util.UUID.randomUUID().toString() + ".jpg"
        File(folder, name).writeBytes(jpeg); name
    } catch (e: Exception) { null }

    fun photoFile(doc: ReadDocument): File? = doc.photoFile?.let { File(folder, it) }?.takeIf { it.exists() }

    private fun toJson(d: ReadDocument): JsonObject = buildJsonObject {
        put("id", d.id); put("kind", d.kind.name); put("party", d.party); put("number", d.number); put("date", d.date)
        put("amountCents", d.amountCents); put("currency", d.currency); put("status", d.status.name)
        put("warnings", JsonArray(d.warnings.map { JsonPrimitive(it) })); put("evidence", d.evidence.name); put("ranOn", d.ranOn.name)
        put("addedAt", d.addedAt); put("photoFile", d.photoFile)
    }

    private fun fromJson(o: JsonObject): ReadDocument? = try {
        fun s(k: String) = o[k]?.jsonPrimitive?.takeIf { it.isString }?.content
        ReadDocument(
            id = s("id")!!, kind = DocumentKind.valueOf(s("kind")!!), party = s("party"), number = s("number"), date = s("date")!!,
            amountCents = o["amountCents"]!!.jsonPrimitive.long, currency = s("currency")!!, status = ReadStatus.valueOf(s("status")!!),
            warnings = o["warnings"]?.jsonArray?.map { it.jsonPrimitive.content } ?: emptyList(),
            evidence = EvidenceLevel.valueOf(s("evidence")!!), ranOn = RanOn.valueOf(s("ranOn")!!),
            addedAt = o["addedAt"]?.jsonPrimitive?.long ?: 0L, photoFile = s("photoFile"),
        )
    } catch (e: Exception) { null }
}
