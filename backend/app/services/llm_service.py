from langchain_openai import ChatOpenAI
from langchain_core.messages import HumanMessage, SystemMessage
from ..core.config import settings


class ProcurementCopilot:
    def __init__(self):
        self.api_key = settings.OPENAI_API_KEY
        if self.api_key:
            self.llm = ChatOpenAI(
                temperature=0.2,
                openai_api_key=self.api_key,
                model="gpt-4o-mini",
            )
        else:
            self.llm = None

    def answer_project_query(self, query: str, project_context: str) -> str | None:
        """
        Uses the LLM strictly scoped to this project's live database context.
        Returns None if OPENAI_API_KEY is not configured so the router can use
        its live-DB deterministic responder.
        """
        if not self.llm:
            return None

        system = SystemMessage(
            content=(
                "You are the SmartProcure Assistant for this specific inventory and procurement system. "
                "Answer ONLY using the LIVE PROJECT DATA provided below. "
                "Use simple, clear words. Keep answers short and practical. "
                "If the user asks about anything outside inventory, purchase orders, suppliers, stock alerts, or forecasting in this project, "
                "reply politely: 'I can only answer questions about this project\\'s inventory, orders, and suppliers.'\n\n"
                f"LIVE PROJECT DATA:\n{project_context}"
            )
        )
        human = HumanMessage(content=query)
        response = self.llm.invoke([system, human])
        return str(response.content)


copilot = ProcurementCopilot()
